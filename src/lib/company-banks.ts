export interface CompanyBankAccount {
  id: "ubl" | "mcb";
  bankName: string;
  shortName: string;
  accountTitle: string;
  accountNo: string;
  branchCode: string;
  branch: string;
  iban: string;
  ibanFormatted: string;
  swiftCode?: string;
}

export const PRIMARY_BANK_ACCOUNT: CompanyBankAccount = {
  id: "ubl",
  bankName: "United Bank Limited (UBL)",
  shortName: "UBL",
  accountTitle: "ASSH Developers (Private) Limited",
  accountNo: "299201412",
  branchCode: "0372",
  branch: "Satellite Town, Rawalpindi",
  iban: "PK35UNIL0109000299201412",
  ibanFormatted: "PK35 UNIL 0109 0002 9920 1412",
  swiftCode: "UNILPKKA741",
};

export const SECONDARY_BANK_ACCOUNT: CompanyBankAccount = {
  id: "mcb",
  bankName: "MCB Bank Limited",
  shortName: "MCB",
  accountTitle: "ASSH Developers (Private) Limited",
  accountNo: "1690637751018186",
  branchCode: "0633",
  branch: "Satellite Town Branch, Rawalpindi-Murree Road",
  iban: "PK92MUCB1690637751018186",
  ibanFormatted: "PK92 MUCB 1690 6377 5101 8186",
};

export const COMPANY_BANK_ACCOUNTS: readonly [CompanyBankAccount, CompanyBankAccount] = [
  PRIMARY_BANK_ACCOUNT,
  SECONDARY_BANK_ACCOUNT,
];
