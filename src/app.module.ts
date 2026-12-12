import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ZodValidationPipe } from 'nestjs-zod';
import { CashRegisterModule } from './api/modules/cash-register.module';
import { CategoryModule } from './api/modules/category.module';
import { CustomerModule } from './api/modules/customer.module';
import { MembershipPlanModule } from './api/modules/membership-plan.module';
import { UserModule } from './api/modules/user.module';
import { PrismaModule } from './prisma/prisma.module';
import { JwtAuthGuard } from './api/guards/jwt-auth.guard';
import { ProductModule } from './api/modules/product.module';
import { InventoryMovementModule } from './api/modules/inventory-movement.module';
import { SaleModule } from './api/modules/sale.module';
import { PaymentModule } from './api/modules/payment.module';
import { SaleItemModule } from './api/modules/sale-item.module';
import { MembershipModule } from './api/modules/membership.module';
import { DashboardModule } from './api/modules/dashboard.module';
import { AllExceptionsFilter } from './api/interceptors/http-exception.filter';
import { LoggingModule } from './infrastructure/logging/logging.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    // Logging estructurado JSON (global): AppLogger, x-request-id, log de
    // acceso por petición.
    LoggingModule,
    // Tareas programadas (@Cron), p. ej. la expiración diaria de membresías.
    ScheduleModule.forRoot(),
    PrismaModule,
    CustomerModule,
    CategoryModule,
    MembershipPlanModule,
    CashRegisterModule,
    ProductModule,
    UserModule,
    InventoryMovementModule,
    SaleModule,
    PaymentModule,
    SaleItemModule,
    MembershipModule,
    DashboardModule,
  ],
  providers: [
    {
      provide: APP_PIPE,
      useClass: ZodValidationPipe,
    },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
  controllers: [],
})
export class AppModule {}
