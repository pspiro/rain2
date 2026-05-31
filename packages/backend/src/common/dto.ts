import { createZodDto } from 'nestjs-zod';
import {
  CreateClientRequestSchema,
  CreateProjectRequestSchema,
  CreateInvoiceRequestSchema,
  UpdateInvoiceRequestSchema,
  SendInvoiceRequestSchema,
  CreateFreelancerRequestSchema,
  CheckoutRequestSchema,
  ClientFilterQuerySchema,
  ClientProjectFilterQuerySchema,
} from '@rain2/shared';

// Request body DTOs (validated by the global ZodValidationPipe).
export class CreateClientDto extends createZodDto(CreateClientRequestSchema) {}
export class CreateProjectDto extends createZodDto(CreateProjectRequestSchema) {}
export class CreateInvoiceDto extends createZodDto(CreateInvoiceRequestSchema) {}
export class UpdateInvoiceDto extends createZodDto(UpdateInvoiceRequestSchema) {}
export class SendInvoiceDto extends createZodDto(SendInvoiceRequestSchema) {}
export class CreateFreelancerDto extends createZodDto(CreateFreelancerRequestSchema) {}
export class CheckoutDto extends createZodDto(CheckoutRequestSchema) {}

// Query DTOs.
export class ClientFilterQueryDto extends createZodDto(ClientFilterQuerySchema) {}
export class ClientProjectFilterQueryDto extends createZodDto(ClientProjectFilterQuerySchema) {}
