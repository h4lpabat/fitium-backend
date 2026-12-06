import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { OpenCashRegisterUseCase } from 'src/application/use-cases/cash-register/open-cash-register.use-case';
import { FindAllCashRegisterUseCase } from 'src/application/use-cases/cash-register/find-all-cash-register.use-case';
import { FindOpenCashRegisterUseCase } from 'src/application/use-cases/cash-register/find-open-cash-register.use-case';
import {
  CloseCashRegisterRequestDto,
  CloseCashRegisterSchema,
  CreateCashRegisterRequestDto,
  CreateCashRegisterSchema,
} from '../dtos/cash-register/create-cash-register.request';
import { CloseCashRegisterUseCase } from 'src/application/use-cases/cash-register/close-cash-register.use-case';
import { CurrentUser } from '../decorators/current-user.decorator';
import { unwrap } from '../shared/unwrap';
import { ZodValidationPipe } from 'nestjs-zod';
import { FindByIdCashRegisterUseCase } from 'src/application/use-cases/cash-register/find-by-id-cash-register.use-case';
import { IdParamSchema } from '../dtos/shared/id';
import { GetCashRegisterSummaryUseCase } from 'src/application/use-cases/cash-register/get-cash-register-summary.use-case';

@Controller('cash-registers')
export class CashRegisterController {
  constructor(
    private readonly openCashRegisterUseCase: OpenCashRegisterUseCase,
    private readonly closeCashRegisterUseCase: CloseCashRegisterUseCase,
    private readonly findAllCashRegisterUseCase: FindAllCashRegisterUseCase,
    private readonly findOpenCashRegisterUseCase: FindOpenCashRegisterUseCase,
    private readonly findByIdCashRegisterUseCase: FindByIdCashRegisterUseCase,
    private readonly getCashRegisterSummaryUseCase: GetCashRegisterSummaryUseCase,
  ) {}

  @Post()
  async open(
    @CurrentUser('sub')
    userId: string,
    @Body(new ZodValidationPipe(CreateCashRegisterSchema))
    request: CreateCashRegisterRequestDto,
  ) {
    return unwrap(await this.openCashRegisterUseCase.execute(userId, request));
  }

  @Get('open')
  async findOpen() {
    return unwrap(await this.findOpenCashRegisterUseCase.execute());
  }

  // Debe declararse antes de ':id/summary' para que 'open' no se tome como id.
  @Get('open/summary')
  async openSummary() {
    return unwrap(await this.getCashRegisterSummaryUseCase.executeOpen());
  }

  @Get(':id/summary')
  async summary(@Param('id', new ZodValidationPipe(IdParamSchema)) id: string) {
    return unwrap(await this.getCashRegisterSummaryUseCase.execute(id));
  }

  @Get()
  async findAll() {
    return unwrap(await this.findAllCashRegisterUseCase.execute());
  }

  @Get(':id')
  async findById(
    @Param('id', new ZodValidationPipe(IdParamSchema)) cashId: string,
  ) {
    return unwrap(await this.findByIdCashRegisterUseCase.execute(cashId));
  }

  @Patch('close/:id')
  async close(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
    @Body(new ZodValidationPipe(CloseCashRegisterSchema))
    request: CloseCashRegisterRequestDto,
    @CurrentUser('sub') userId: string,
  ) {
    return unwrap(
      await this.closeCashRegisterUseCase.execute(id, userId, request),
    );
  }
}
