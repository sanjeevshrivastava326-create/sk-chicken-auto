// Display labels shared by server pages and browser forms.
export const ROLE_LABEL: Record<string, string> = {
  DRIVER: "Driver",
  CLEANER: "Cleaner",
  HELPER: "Helper",
  CUTTER: "Cutter",
  OTHER: "Other",
};
export const SALARY_LABEL: Record<string, string> = {
  ADVANCE: "Salary taken (advance)",
  DEDUCTION: "Cut from salary",
  BONUS: "Bonus / extra",
  PAYMENT: "Salary paid",
};

/** Drivers the owner enters records for get an address that never receives mail. */
export const NO_LOGIN_DOMAIN = "no-login.invalid";
export const hasLogin = (email: string) =>
  !email.endsWith("@" + NO_LOGIN_DOMAIN);
