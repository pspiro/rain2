workspace "Freelancer Invoicing System" "C4 model for an invoicing system where freelancers send invoices and clients pay by card or crypto." {

    model {
        # --- People ---
        freelancer = person "Freelancer" "Creates clients, projects and invoices; sends invoices and tracks payments."
        client = person "Client" "Receives invoices by email and pays them online by card or crypto."

        # --- External systems ---
        stripe    = softwareSystem "Stripe" "Hosted card checkout and signed payment webhooks." "External"
        coinbase  = softwareSystem "Coinbase Commerce" "Hosted crypto (USDC on Base) checkout and signed payment webhooks." "External"
        ses       = softwareSystem "Amazon SES" "Sends transactional email (invoice, payment-received notification, client receipt)." "External"
        telemetry = softwareSystem "New Relic" "Receives OTLP traces and metrics (CloudWatch + X-Ray / New Relic)." "External"

        # --- Test client (outside the system; testing/demo only) ---
        spa = softwareSystem "Single-Page Application" "React test/demo client for the invoicing API (dashboard + pay page). Not part of the system — the API works without it. Static files via nginx on Amazon Lightsail at rain-spiro-demo.click." "WebApp"

        # --- The system ---
        invoicing = softwareSystem "Freelancer Invoicing System" "Lets freelancers send invoices and clients pay by card or crypto." {

            apiGateway = container "API Gateway" "Thin front door at api.rain-spiro-demo.click; forwards all HTTPS to the Lambda. Throttle 20 rps; api-key auth in NestJS." "Amazon API Gateway (REST, proxy integration)" {
                proxyRoute   = component "Catch-all Route" "ANY /{proxy+} with Lambda proxy integration: forwards every request to the Lambda. No per-path config — routing happens in NestJS." "API Gateway resource + method"
                apiKeys      = component "API Keys & Usage Plans" "The gateway's built-in API-key auth + per-key quotas/throttles. NOTE: this app authenticates in a NestJS guard, so this knob is currently unused." "API Gateway usage plan"
                throttling   = component "Throttling" "Stage-level default rate limit: 20 req/s, burst 40, applied across the whole API." "API Gateway stage setting"
                customDomain = component "SSL Termination" "api.rain-spiro-demo.click, served via an ACM certificate and a base-path mapping to the stage." "API Gateway custom domain"
            }

            apiApp = container "API Application" "All invoicing, project, payment and webhook logic; runs the whole NestJS app in one function." "NestJS on AWS Lambda (provisioned concurrency = 1)" {
                clientsModule      = component "Clients Module" "Manage clients; generate and hash one-time API keys." "NestJS controller + service"
                projectsModule     = component "Projects Module" "Ties all project elements together; exposes project balance + ledger." "NestJS controller + service"
                invoicesModule     = component "Invoices Module" "Create, update, and send invoices." "NestJS controller + service"
                ledgerService      = component "Project Ledger" "Pure: computes project balance (Σ sent invoice totals − Σ payments) and the credit-card-style transaction ledger." "TypeScript domain logic"
                checkoutService    = component "Checkout Service" "Create a Stripe session or Coinbase charge for the project's outstanding balance" "TypeScript service"
                paymentsModule     = component "Payments Module" "Provider-agnostic payment recording against the project" "NestJS controller + service"
                webhooksController = component "Webhooks Controller" "Receives payment updates from payment providers." "NestJS controller"
                reconciliationService = component "Reconciliation Service" "Nightly sweep of payment providers to reconcile payments and pick up missed transactions" "TypeScript service"
                persistence        = component "Persistence (Prisma)" "Type-safe repositories over PostgreSQL." "Prisma"
                telemetrySdk       = component "Telemetry" "OpenTelemetry SDK + auto-instrumentations" "OpenTelemetry Node SDK / ADOT"
            }

            database = container "Database" "Project-ledger schema (Aurora Serverless v2 via RDS Proxy): five tables; balances are computed, never stored. Double-click for the tables + foreign keys." "PostgreSQL — Aurora Serverless v2, via RDS Proxy" "Database" {
                freelancerTbl = component "freelancer" "Columns: id (uuid PK); name (text); email (text, UNIQUE across system); api_key_hash (text, SHA-256 of the one-time API key); created_at (timestamptz)." "PostgreSQL table"
                clientTbl     = component "client" "Columns: id (uuid PK); freelancer_id (uuid FK -> freelancer, NOT NULL); name (text); email (text, UNIQUE across system); api_key_hash (text); created_at (timestamptz)." "PostgreSQL table"
                projectTbl    = component "project" "Columns: id (uuid PK); freelancer_id (uuid FK -> freelancer); client_id (uuid FK -> client); name (text); description (text); date_started (date, display only); estimated_amount, not_to_exceed_amount (numeric, display only - NTE not enforced); created_at (timestamptz)." "PostgreSQL table"
                invoiceTbl    = component "invoice" "Columns: id (uuid PK); project_id (uuid FK -> project, NOT NULL - the only owner link); status (created|sent); invoice_date (date); tax_rate (numeric NOT NULL DEFAULT 0); line_items (jsonb, >= 1 of {date,description,hours,rate}); created_at, updated_at (timestamptz)." "PostgreSQL table"
                paymentTbl    = component "payment" "Columns: id (uuid PK); project_id (uuid FK -> project, NOT NULL); provider (stripe|coinbase); method (card|crypto); amount (numeric); currency (USD); provider_event_id (text, UNIQUE - idempotency key); tx_hash (text, nullable, crypto only); received_at (timestamptz)." "PostgreSQL table"

                # Foreign keys (shown on the Database component view)
                clientTbl  -> freelancerTbl "freelancer_id"
                projectTbl -> freelancerTbl "freelancer_id"
                projectTbl -> clientTbl     "client_id"
                invoiceTbl -> projectTbl    "project_id"
                paymentTbl -> projectTbl    "project_id"
            }
        }

        # --- Context & container relationships ---
        freelancer -> spa "Manages clients, projects and invoices using" "HTTPS"
        freelancer -> apiGateway "Calls the API directly (no frontend required)" "JSON/HTTPS, x-api-key"
        client -> apiGateway "Pays an invoice / checks the balance via the public endpoints" "JSON/HTTPS (public)"

        spa -> apiGateway "Makes API calls to (cross-origin; allowed via CORS)" "JSON/HTTPS, x-api-key, CORS"
        apiGateway -> apiApp "Forwards ALL requests to (proxy integration); NestJS routes each path to its controller" "JSON/HTTPS"
        apiApp -> database "Reads from and writes to" "SQL/TLS (Prisma + RDS Proxy)"
        apiApp -> stripe "Creates Checkout Sessions via" "HTTPS"
        apiApp -> coinbase "Creates charges via" "HTTPS"
        stripe -> apiApp "Sends signed payment webhooks to" "HTTPS"
        coinbase -> apiApp "Sends signed payment webhooks to" "HTTPS"
        apiApp -> ses "Sends invoice and payment-received emails via" "HTTPS"
        apiApp -> telemetry "Exports traces and metrics to" "OTLP"
        ses -> client "Delivers invoice + payment-receipt email to" "Email"
        ses -> freelancer "Delivers payment-received email to" "Email"

        # --- Component relationships (inside the API Application) ---
        # NOTE: API Gateway does NO path-based routing. With the proxy integration it forwards
        # ALL requests to the Lambda (see "apiGateway -> apiApp" above); NestJS dispatches each
        # path to the owning controller/module below — "endpoints are code, not config" (§8).

        paymentsModule -> checkoutService "Creates checkout via (on /checkout)"
        invoicesModule -> persistence "Reads/writes via"
        invoicesModule -> ses "Emails the pay-page link via (on send)"
        projectsModule -> ledgerService "Computes balance + ledger via"
        projectsModule -> persistence "Reads/writes via"
        clientsModule -> persistence "Reads/writes via"

        checkoutService -> stripe "Creates Checkout Session via" "HTTPS"
        checkoutService -> coinbase "Creates charge via" "HTTPS"

        stripe -> webhooksController "Sends signed webhook to" "HTTPS"
        coinbase -> webhooksController "Sends signed webhook to" "HTTPS"
        webhooksController -> paymentsModule "Forwards verified payment to"
        paymentsModule -> persistence "Idempotent insert against project via"
        paymentsModule -> ses "Emails freelancer + client on payment received via"

        reconciliationService -> stripe "Lists recent charges/events via (nightly)" "HTTPS"
        reconciliationService -> coinbase "Lists recent charges via (nightly)" "HTTPS"
        reconciliationService -> paymentsModule "Replays missed payments to (idempotent)"
        reconciliationService -> persistence "Reads/writes the last-run cursor via"

        persistence -> database "Reads from and writes to" "SQL/TLS (Prisma + RDS Proxy)"
        telemetrySdk -> telemetry "Exports traces and metrics to" "OTLP"

        # --- Deployment topology (AWS) ---
        deploymentEnvironment "Production" {
            deploymentNode "Amazon Route 53" "DNS for rain-spiro-demo.click" "AWS" {
                infrastructureNode "DNS records" "apex A -> Lightsail static IP; api ALIAS -> API Gateway custom domain"
            }
            deploymentNode "Amazon Lightsail" "nginx serving the static React bundle; TLS via Let's Encrypt; reached at rain-spiro-demo.click" "AWS" {
                softwareSystemInstance spa
            }
            deploymentNode "Amazon Web Services" "AWS Cloud" {
                deploymentNode "us-east-1" "AWS Region" {
                    deploymentNode "Amazon API Gateway" "REST API (proxy integration), custom domain api.rain-spiro-demo.click" {
                        containerInstance apiGateway
                    }
                    deploymentNode "AWS Lambda" "NestJS app, alias 'live', provisioned concurrency = 1" {
                        containerInstance apiApp
                    }
                    deploymentNode "Amazon EventBridge Scheduler" "Triggers the nightly payment-reconciliation sweep" {
                        infrastructureNode "Nightly cron rule" "Invokes the Lambda's reconciliation path as the webhook fallback"
                    }
                    deploymentNode "Amazon VPC" "Private networking" {
                        deploymentNode "Amazon RDS Proxy" "Connection pooling" {
                            deploymentNode "Amazon Aurora Serverless v2 (PostgreSQL)" "Aurora Serverless v2" {
                                containerInstance database
                            }
                        }
                    }
                }
            }
        }
    }

    views {
        systemContext invoicing "SystemContext" "People and external systems around the invoicing system." {
            include *
            exclude ses
            exclude spa
        }

        container invoicing "Containers" "The frontend, API Gateway, NestJS Lambda, and database." {
            include *
        }

        component apiApp "Components" "Modules inside the NestJS API application." {
            include *
            #autolayout lr
        }

        # --- API Gateway configurable items (double-click API Gateway in the Containers view to open this) ---
        component apiGateway "ApiGatewayConfig" "Main configurable items of the API Gateway front door." {
            include *
            autolayout tb
        }

        # --- Database tables (double-click the Database in the Containers view to open this) ---
        component database "DataModel" "The five project-ledger tables and their foreign keys." {
            include *
        }

        # --- Code level (C4 L4): dummy/placeholder image view for the payment table ---
        # Structurizr has no model-driven "code" elements; the level-4 "Code" view is an
        # image view attached to a component. This is a placeholder stand-in.
        image paymentTbl "PaymentCode" {
            image "https://placehold.co/720x460?text=payment+table+code-level+(dummy)"
            title "payment - code level (dummy placeholder)"
        }

        dynamic apiApp "CardPaymentConfirmation" "How a confirmed card payment (Stripe) is applied to the project." {
            stripe -> webhooksController "Sends signed checkout.session.completed webhook"
            webhooksController -> paymentsModule "Verifies signature; resolves project from provider metadata"
            paymentsModule -> persistence "Idempotent insert of payment against project_id (dedupe on provider_event_id)"
            paymentsModule -> ses "Sends payment-received email to the freelancer and a receipt to the client"
            autolayout lr
        }

        dynamic apiApp "CryptoPaymentConfirmation" "How a confirmed crypto payment (Coinbase Commerce) is applied to the project — symmetric to the card path." {
            coinbase -> webhooksController "Sends signed charge:confirmed webhook"
            webhooksController -> paymentsModule "Verifies signature; resolves project from provider metadata"
            paymentsModule -> persistence "Idempotent insert of payment against project_id (dedupe on provider_event_id)"
            paymentsModule -> ses "Sends payment-received email to the freelancer and a receipt to the client"
            autolayout lr
        }

        dynamic apiApp "MissedPaymentReconciliation" "Nightly fallback when a webhook was missed: the reconciliation sweep re-ingests the payment through the same idempotent path." {
            reconciliationService -> stripe "Lists recent charges/events since the last-run cursor"
            reconciliationService -> coinbase "Lists recent confirmed charges since the last-run cursor"
            reconciliationService -> paymentsModule "Replays any payment not already recorded (resolves project from metadata)"
            paymentsModule -> persistence "Idempotent insert against project_id (dedupe on provider_event_id — skips ones already ingested)"
            paymentsModule -> ses "Sends payment-received email to the freelancer and a receipt to the client"
            autolayout lr
        }

        styles {
            element "Person" {
                shape Person
                background #08427b
                color #ffffff
            }
            element "Software System" {
                background #1168bd
                color #ffffff
            }
            element "External" {
                background #8a8a8a
                color #ffffff
            }
            element "Container" {
                background #438dd5
                color #ffffff
            }
            element "WebApp" {
                shape WebBrowser
            }
            element "Database" {
                shape Cylinder
            }
            element "Component" {
                background #85bbf0
                color #000000
            }
        }
    }
}
