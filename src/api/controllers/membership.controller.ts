// import {
//   BadRequestException,
//   Body,
//   Controller,
//   Get,
//   Param,
//   Patch,
//   Post,
// } from '@nestjs/common';
// import { CreateMembershipUseCase } from 'src/application/use-cases/membership/create-membership.use-case';
// import { FindAllMembershipUseCase } from 'src/application/use-cases/membership/find-all-membership.use-case';
// import { FindAllMembershipByMemberUseCase } from 'src/application/use-cases/membership/find-all-membership-by-member.use-case';
// import { CreateMembershipRequestDto } from '../dtos/membership/create-membership.request';

// @Controller('memberships')
// export class MembershipController {
//   constructor(
//     private readonly createMembershipUseCase: CreateMembershipUseCase,
//     private readonly findAllMembershipUseCase: FindAllMembershipUseCase,
//     private readonly findAllMembershipByMemberUseCase: FindAllMembershipByMemberUseCase,
//   ) {}

//   @Post()
//   async create(@Body() request: CreateMembershipRequestDto) {
//     const membership = await this.createMembershipUseCase.execute(request);

//     if (membership.isFailure()) {
//       return new BadRequestException(membership.getError().message);
//     }

//     return membership.getValue();
//   }

//   @Get()
//   async findAll() {
//     const memberships = await this.findAllMembershipUseCase.execute();

//     if (memberships.isFailure()) {
//       return new BadRequestException(memberships.getError().message);
//     }

//     return memberships.getValue();
//   }

//   @Get('member/:id')
//   async findAllByMember(@Param('id') memberId: string) {
//     const memberships =
//       await this.findAllMembershipByMemberUseCase.execute(memberId);

//     if (memberships.isFailure()) {
//       return new BadRequestException(memberships.getError().message);
//     }

//     return memberships.getValue();
//   }
// }
