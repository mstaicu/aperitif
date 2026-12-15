import { Type } from "@fastify/type-provider-typebox";

import { RegistrationResponseJSON } from "./webauthn.schemas.mjs";

export const PasskeyRegistrationBody = Type.Object(
  {
    registration: RegistrationResponseJSON,
  },
  { additionalProperties: false, title: "PasskeyRegistrationBody" },
);
