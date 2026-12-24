import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from "n8n-workflow";

/** A Leap API key, sent as a bearer token. A key runs on its workspace's paid balance. */
export class LeapApi implements ICredentialType {
  name = "leapApi";

  displayName = "Leap API";

  icon = { light: "file:leap.svg", dark: "file:leap.svg" } as const;

  documentationUrl = "https://www.tryleap.ai/docs/integrations/n8n";

  properties: INodeProperties[] = [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      typeOptions: { password: true },
      default: "",
      required: true,
      description:
        "A key from https://app.tryleap.ai/go/api. Keys run on paid credit: pick a plan on the same page first, from $5 a month.",
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: "generic",
    properties: {
      headers: { Authorization: "=Bearer {{$credentials.apiKey}}" },
    },
  };

  // Reading the balance needs a valid key and changes nothing.
  test: ICredentialTestRequest = {
    request: { baseURL: "https://api.tryleap.ai", url: "/v1/credits" },
  };
}
