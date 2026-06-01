import { createZodDto } from 'nestjs-zod';
import {
  CreateClientRequestSchema,
  CreateProjectRequestSchema,
  CreateInvoiceRequestSchema,
  UpdateInvoiceRequestSchema,
  SendInvoiceRequestSchema,
  CreateFreelancerRequestSchema,
  CheckoutRequestSchema,
  CreatePaymentRequestSchema,
  ClientFilterQuerySchema,
  ClientProjectFilterQuerySchema,
  ClientSchema,
  CreateClientResponseSchema,
  CreateFreelancerResponseSchema,
  ProjectSchema,
  ProjectDetailSchema,
  ProjectSummarySchema,
  ProjectPaySummarySchema,
  ClientProjectDetailSchema,
  InvoiceSchema,
  PaymentSchema,
  CheckoutResponseSchema,
  WebhookAckSchema,
} from '@rain2/shared';

// Request body DTOs (validated by the global ZodValidationPipe).
export class CreateClientDto extends createZodDto(CreateClientRequestSchema) {}
export class CreateProjectDto extends createZodDto(CreateProjectRequestSchema) {}
export class CreateInvoiceDto extends createZodDto(CreateInvoiceRequestSchema) {}
export class UpdateInvoiceDto extends createZodDto(UpdateInvoiceRequestSchema) {}
export class SendInvoiceDto extends createZodDto(SendInvoiceRequestSchema) {}
export class CreateFreelancerDto extends createZodDto(CreateFreelancerRequestSchema) {}
export class CheckoutDto extends createZodDto(CheckoutRequestSchema) {}
export class CreatePaymentDto extends createZodDto(CreatePaymentRequestSchema) {}

// Query DTOs.
export class ClientFilterQueryDto extends createZodDto(ClientFilterQuerySchema) {}
export class ClientProjectFilterQueryDto extends createZodDto(ClientProjectFilterQuerySchema) {}

// Response DTOs — only used to drive Swagger response schemas (@ApiOkResponse /
// @ApiCreatedResponse). For list endpoints, decorate with `isArray: true`.
export class ClientDto extends createZodDto(ClientSchema) {}
export class CreateClientResponseDto extends createZodDto(CreateClientResponseSchema) {}
export class CreateFreelancerResponseDto extends createZodDto(CreateFreelancerResponseSchema) {}
export class ProjectDto extends createZodDto(ProjectSchema) {}
export class ProjectDetailDto extends createZodDto(ProjectDetailSchema) {}
export class ProjectSummaryDto extends createZodDto(ProjectSummarySchema) {}
export class ProjectPaySummaryDto extends createZodDto(ProjectPaySummarySchema) {}
export class ClientProjectDetailDto extends createZodDto(ClientProjectDetailSchema) {}
export class InvoiceDto extends createZodDto(InvoiceSchema) {}
export class PaymentDto extends createZodDto(PaymentSchema) {}
export class CheckoutResponseDto extends createZodDto(CheckoutResponseSchema) {}
export class WebhookAckDto extends createZodDto(WebhookAckSchema) {}
