import { Result } from 'src/shared/result';
import { MembershipPlan } from '../entities/membership-plan.entity';
import { RepositoryError } from '../errors/repository.error';

export interface MembershipPlanRepository {
  create(
    plan: MembershipPlan,
  ): Promise<Result<MembershipPlan, RepositoryError>>;
  update(
    plan: MembershipPlan,
  ): Promise<Result<MembershipPlan, RepositoryError>>;
  findAll(): Promise<Result<MembershipPlan[], RepositoryError>>;
  findById(planId: string): Promise<Result<MembershipPlan, RepositoryError>>;
}
