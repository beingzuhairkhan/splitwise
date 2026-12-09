import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Request, Response } from 'express';
import { CurrentUser } from '../auth/auth.decorators';
import { ReceiptsService } from './receipts.service';

type UserContext = { id: string };
const imageUpload = FileInterceptor('receipt', {
  storage: memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

@ApiTags('receipts')
@ApiBearerAuth()
@Controller()
export class ReceiptsController {
  constructor(private readonly receipts: ReceiptsService) {}

  @Post('receipts/:billId/upload')
  @UseInterceptors(imageUpload)
  upload(
    @CurrentUser() user: UserContext,
    @Param('billId') billId: string,
    @Headers('idempotency-key') idempotencyKey: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.receipts.upload(user.id, billId, file, idempotencyKey || '');
  }

  @Get('receipts/jobs/:jobId')
  status(@CurrentUser() user: UserContext, @Param('jobId') jobId: string) {
    return this.receipts.status(user.id, jobId);
  }

  @Post('receipts/jobs/:jobId/retry')
  retry(@CurrentUser() user: UserContext, @Param('jobId') jobId: string) {
    return this.receipts.retry(user.id, jobId);
  }

  @Get('receipts/jobs/:jobId/image')
  async image(
    @CurrentUser() user: UserContext,
    @Param('jobId') jobId: string,
    @Res() response: Response,
  ) {
    const receipt = await this.receipts.receiptImage(user.id, jobId);
    response.setHeader('Cache-Control', 'private, no-store');
    response.type(receipt.mimeType).send(receipt.buffer);
  }

  @Post('receipts/:billId/assign/preview')
  preview(
    @CurrentUser() user: UserContext,
    @Param('billId') billId: string,
    @Body() body: { instruction?: string },
  ) {
    if (!body.instruction?.trim()) throw new BadRequestException('instruction is required');
    return this.receipts.previewAssignment(user.id, billId, body.instruction);
  }

  @Post('receipts/:billId/assign/confirm')
  confirm(
    @CurrentUser() user: UserContext,
    @Param('billId') billId: string,
    @Body() body: unknown,
  ) {
    return this.receipts.confirmAssignment(user.id, billId, body);
  }

  @Post('voice/transcribe')
  @UseInterceptors(FileInterceptor('audio', {
    storage: memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  }))
  transcribe(@CurrentUser() user: UserContext, @UploadedFile() file: Express.Multer.File) {
    return this.receipts.transcribe(user.id, file);
  }
}
