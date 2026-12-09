import { Body, Controller, Get, Param, Patch, Post, UnprocessableEntityException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BillsService, BillPatchSchema } from './bills.service';
import { CalculationService } from './calculation.service';
import { CurrentUser } from '../auth/auth.decorators';
import { z } from 'zod';

const CreateBillSchema = z.object({ title: z.string().trim().min(1).max(120) }).strict();

@ApiTags('bills')
@ApiBearerAuth()
@Controller('bills')
export class BillsController {
  constructor(
    private readonly bills: BillsService,
    private readonly calculation: CalculationService,
  ) {}

  @Post()
  create(@CurrentUser() user: { id: string }, @Body() body: unknown) {
    const { title } = CreateBillSchema.parse(body);
    return this.bills.create(user.id, title);
  }

  @Get()
  list(@CurrentUser() user: { id: string }) {
    return this.bills.list(user.id);
  }

  @Get(':id')
  get(@CurrentUser() user: { id: string }, @Param('id') id: string) {
    return this.bills.get(user.id, id);
  }

  @Patch(':id')
  patch(@CurrentUser() user: { id: string }, @Param('id') id: string, @Body() body: unknown) {
    const parsed = BillPatchSchema.parse(body);
    return this.bills.patch(user.id, id, parsed);
  }

  @Post(':id/participants/:participantId/settled')
  setParticipantSettled(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
    @Param('participantId') participantId: string,
    @Body() body: unknown,
  ) {
    const parsed = z.object({ settled: z.boolean() }).strict().parse(body);
    return this.bills.setParticipantSettled(user.id, id, participantId, parsed.settled);
  }

  @Post(':id/calculate')
  async calculate(@CurrentUser() user: { id: string }, @Param('id') id: string) {
    const bill = await this.bills.get(user.id, id);
    if (bill.status === 'FINAL' && bill.finalShares) return bill.finalShares;
    if (['PENDING', 'PROCESSING'].includes(bill.receiptState)) {
      throw new UnprocessableEntityException('Wait for receipt processing to finish before calculating');
    }
    if (bill.subtotalPaise == null || bill.taxPaise == null || bill.serviceChargePaise == null ||
      bill.tipPaise == null || bill.discountPaise == null || bill.finalTotalPaise == null) {
      throw new UnprocessableEntityException('Correct every receipt total before calculating');
    }
    const result = this.calculation.calculate(
      bill.participants,
      bill.items,
      bill.subtotalPaise,
      bill.taxPaise,
      bill.serviceChargePaise,
      bill.tipPaise,
      bill.discountPaise,
      bill.finalTotalPaise,
    );
    await this.bills.finalize(user.id, id, bill.version, result);
    return result;
  }
}
