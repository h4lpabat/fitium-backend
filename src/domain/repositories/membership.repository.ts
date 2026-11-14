import { Result } from 'src/shared/result';
import { Membership } from '../entities/membership.entity';
import { RepositoryError } from '../errors/repository.error';

export interface MembershipRepository {
  create(membership: Membership): Promise<Result<Membership, RepositoryError>>;
  findAll(): Promise<Result<Membership[], RepositoryError>>;
  findAllByMemberId(
    memberId: string,
  ): Promise<Result<Membership[], RepositoryError>>;
  findByDate(date: Date): Promise<Result<Membership, RepositoryError>>;
}
