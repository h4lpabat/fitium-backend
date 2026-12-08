import { MembershipPlan } from 'src/domain/entities/membership-plan.entity';
import { CreateMembershipPlanOutput } from '../use-cases/membership-plan/dtos/create-membership-plan.output';

export class MembershipPlanMapper {
  static toResponseDTO(plan: MembershipPlan): CreateMembershipPlanOutput {
    if (!plan.isPersisted()) {
      throw new Error('El plan de membresía no ha sido persistido');
    }

    return {
      id: plan.id as string,
      name: plan.name,
      durationDays: plan.durationDays,
      durationMonths: plan.durationMonths,
      price: plan.price,
      status: plan.isActive,
    };
  }
}
