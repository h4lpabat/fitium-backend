export interface CreateMembershipPlanOutput {
  id: string;
  name: string;
  durationDays: number;
  durationMonths: number;
  status: boolean;
  price: number;
}
