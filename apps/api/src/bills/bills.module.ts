import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Bill, BillSchema } from './bill.schema';
import { BillsController } from './bills.controller';
import { BillsService } from './bills.service';
import { CalculationService } from './calculation.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Bill.name, schema: BillSchema }])],
  controllers: [BillsController],
  providers: [BillsService, CalculationService],
  exports: [BillsService],
})
export class BillsModule {}
