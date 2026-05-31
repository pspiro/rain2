workspace "Freelancer Invoicing System" "C4 model for an invoicing system where freelancers send invoices and clients pay by card or crypto." {

    model {
        # --- People ---
        freelancer = person "Freelancer" "Creates clients, projects and invoices; sends invoices and tracks payments."
        client = person "Client" "Receives invoices by email and pays them online by card or crypto."

        # --- External systems ---
        stripe    = softwareSystem "Stripe" "Hosted card checkout and signed payment webhooks." "External"
        coinbase  = softwareSystem "Coinbase Commerce" "Hosted crypto (USDC on Base) checkout and signed payment webhooks." "External"
        ses       = softwareSystem "Amazon SES" "Sends transactional email (invoice, payment-received notification, client receipt)." "External"
        telemetry = softwareSystem "Observability Backend" "Receives OTLP traces and metrics (CloudWatch + X-Ray / New Relic)." "External"

        # --- The system ---
        invoicing = softwareSystem "Freelancer Invoicing System" "Lets freelancers send invoices and clients pay by card or crypto." {

            spa = container "Single-Page Application" "Freelancer dashboard and client pay page. Served as static files by nginx on Amazon Lightsail at rain-spiro-demo.click." "React + TypeScript (nginx on Amazon Lightsail)" "WebApp"

            apiGateway = container "API Gateway" "Thin front door: forwards all HTTPS requests to the Lambda (proxy integration). Exposed at the custom domain api.rain-spiro-demo.click (Route 53 + ACM). API-key auth is enforced in NestJS, not at the gateway. A stage-level default throttle (20 req/s, burst 40) rate-limits every request across the whole API." "Amazon API Gateway (REST, proxy integration)"

            apiApp = container "API Application" "All invoicing, project, payment and webhook logic; runs the whole NestJS app in one function." "NestJS on AWS Lambda (provisioned concurrency = 1)" {
                clientsModule      = component "Clients Module" "Manage clients; generate and hash one-time API keys." "NestJS controller + service"
                projectsModule     = component "Projects Module" "Manage projects; expose not-to-exceed target (display only) + project balance + ledger." "NestJS controller + service"
                invoicesModule     = component "Invoices Module" "Create/update/send invoices (status created -> sent); compute totals from JSONB line items; invoices stay editable after send." "NestJS controller + service"
                ledgerService      = component "Project Ledger" "Pure: computes project balance (Σ sent invoice totals − Σ payments) and the credit-card-style transaction ledger." "TypeScript domain logic"
                checkoutService    = component "Checkout Service" "Lazily creates a Stripe session or Coinbase charge for the project's outstanding balance, with project_id in metadata." "TypeScript service"
                paymentsModule     = component "Payments Module" "Provider-agnostic payment recording against the project (no per-invoice allocation, no status recompute)." "NestJS controller + service"
                webhooksController = component "Webhooks Controller" "Verifies provider signatures; idempotent payment ingest (dedupe on provider_event_id)." "NestJS controller"
                persistence        = component "Persistence (Prisma)" "Type-safe repositories over PostgreSQL." "Prisma"
                telemetrySdk       = component "Telemetry" "OpenTelemetry SDK + auto-instrumentations; exports OTLP. Cross-cutting over all modules." "OpenTelemetry Node SDK / ADOT"
            }

            database = container "Database" "Freelancers, clients, projects, invoices (JSONB line items), payments." "PostgreSQL — Aurora Serverless v2, via RDS Proxy" "Database"
        }

        # --- Context & container relationships ---
        freelancer -> spa "Manages clients, projects and invoices using" "HTTPS"
        client -> spa "Views and pays invoices using" "HTTPS"
        client -> stripe "Completes card payment on hosted page" "HTTPS"
        client -> coinbase "Completes crypto payment on hosted page" "HTTPS"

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

        persistence -> database "Reads from and writes to" "SQL/TLS (Prisma + RDS Proxy)"
        telemetrySdk -> telemetry "Exports traces and metrics to" "OTLP"

        # --- Deployment topology (AWS) ---
        deploymentEnvironment "Production" {
            deploymentNode "Amazon Route 53" "DNS for rain-spiro-demo.click" "AWS" {
                infrastructureNode "DNS records" "apex A -> Lightsail static IP; api ALIAS -> API Gateway custom domain"
            }
            deploymentNode "Amazon Lightsail" "nginx serving the static React bundle; TLS via Let's Encrypt; reached at rain-spiro-demo.click" "AWS" {
                containerInstance spa
            }
            deploymentNode "Amazon Web Services" "AWS Cloud" {
                deploymentNode "us-east-1" "AWS Region" {
                    deploymentNode "Amazon API Gateway" "REST API (proxy integration), custom domain api.rain-spiro-demo.click" {
                        containerInstance apiGateway
                    }
                    deploymentNode "AWS Lambda" "NestJS app, alias 'live', provisioned concurrency = 1" {
                        containerInstance apiApp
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
            autolayout lr
        }

        container invoicing "Containers" "The frontend, API Gateway, NestJS Lambda, and database." {
            include *
            autolayout lr
        }

        component apiApp "Components" "Modules inside the NestJS API application." {
            include *
            autolayout lr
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

        deployment invoicing "Production" "AWSDeployment" "AWS deployment topology." {
            include *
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
