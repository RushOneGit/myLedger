import { PickType } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { CreateTransactionDto } from './create-transaction.dto';
import { IsNotEqualTo } from '../../../common/decorators/is-not-equal-to.decorator';

export class CreateManualTransferTransactionDto extends PickType(CreateTransactionDto, [
  'amount',
  'operationDate',
]) {
  @IsUUID()
  fromAccountId: string;

  @IsUUID()
  @IsNotEqualTo('fromAccountId')
  toAccountId: string;
}
