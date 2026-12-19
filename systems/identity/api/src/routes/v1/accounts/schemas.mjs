import { Type } from "@fastify/type-provider-typebox";

// A stored name cannot contain a null byte.
const AccountName = Type.String({
  minLength: 1,
  pattern: "^[^\\u0000]*$",
});

export const CreateAccountBody = Type.Object(
  {
    name: {
      ...AccountName,
      not: { pattern: "^\\s*$" },
    },
  },
  { additionalProperties: false },
);

const Account = Type.Object(
  {
    created_at: Type.String({ format: "date-time" }),
    id: Type.String({ format: "uuid" }),
    name: AccountName,
    roles: Type.Array(Type.String(), {
      description: "The authenticated caller's assigned membership roles.",
    }),
  },
  { additionalProperties: false },
);

export const AccountsResponse = Type.Object(
  { accounts: Type.Array(Account) },
  {
    additionalProperties: false,
    description: "Accounts visible to the caller.",
  },
);

export const CreateAccountResponse = Type.Object(
  { account: Account },
  { additionalProperties: false, description: "Created account." },
);
