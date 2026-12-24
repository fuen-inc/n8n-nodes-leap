import type {
  IDataObject,
  IExecuteFunctions,
  ILoadOptionsFunctions,
  INodeExecutionData,
  INodePropertyOptions,
  INodeType,
  INodeTypeDescription,
  JsonObject,
} from "n8n-workflow";
import {
  NodeApiError,
  NodeConnectionTypes,
  NodeOperationError,
} from "n8n-workflow";

import {
  API,
  asGeneration,
  type Generation,
  leapRequest,
  outputsAsBinary,
  param,
  uploadBinary,
  waitFor,
} from "./GenericFunctions";

/** One file an item hands the model: which binary property, and which input takes its ID. */
type FileInput = { binaryProperty: string; field: string; list?: boolean };

const generateOnly = { show: { operation: ["generate"] } };

/**
 * Leap in a workflow: run any model or recipe in Leap's catalog (images,
 * video, music, speech, transcripts) with one request shape, wait for the
 * result, and pass its files on. Runs are paid from the key's workspace
 * balance and only when they succeed.
 */
export class Leap implements INodeType {
  description: INodeTypeDescription = {
    displayName: "Leap AI",
    name: "leap",
    icon: { light: "file:leap.svg", dark: "file:leap.svg" },
    group: ["transform"],
    version: 1,
    subtitle:
      '={{$parameter["operation"] + ": " + ($parameter["model"] || "")}}',
    description:
      "Make images, video, music and speech with Veo, Kling, Seedance, FLUX, GPT Image, ElevenLabs and more, through Leap",
    defaults: { name: "Leap AI" },
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    usableAsTool: true,
    credentials: [{ name: "leapApi", required: true }],
    properties: [
      {
        displayName: "Operation",
        name: "operation",
        type: "options",
        noDataExpression: true,
        default: "generate",
        options: [
          {
            name: "Generate",
            value: "generate",
            action: "Generate with a model",
            description: "Run a model or recipe and wait for what it makes",
          },
          {
            name: "Get Generation",
            value: "getGeneration",
            action: "Get a generation",
            description:
              "Read a run by its ID, waiting for it if it's still going",
          },
          {
            name: "Upload File",
            value: "uploadFile",
            action: "Upload a file",
            description:
              "Store a binary image, video or sound and get its file ID",
          },
          {
            name: "Get Balance",
            value: "getBalance",
            action: "Get the balance",
            description: "Read what the workspace can spend",
          },
        ],
      },
      {
        displayName: "Model Name or ID",
        name: "model",
        type: "options",
        typeOptions: { loadOptionsMethod: "getModels" },
        default: "",
        required: true,
        displayOptions: generateOnly,
        description:
          'The model or recipe to run, such as google/nano-banana or google/veo-3.1. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
      },
      {
        displayName: "Prompt",
        name: "prompt",
        type: "string",
        typeOptions: { rows: 3 },
        default: "",
        displayOptions: generateOnly,
        description:
          "What to make. Sent as the model's prompt; leave it empty for a model without one, and put its words in Input instead (a voice model's text).",
      },
      {
        displayName: "Input (JSON)",
        name: "input",
        type: "json",
        default: "{}",
        displayOptions: generateOnly,
        description:
          'The rest of the model\'s input, as its schema at https://api.tryleap.ai/v1/public/models/{ID} lists it, such as {"aspect_ratio": "16:9", "duration": 5}. Unknown fields are refused.',
      },
      {
        displayName: "Files",
        name: "files",
        type: "fixedCollection",
        typeOptions: { multipleValues: true },
        placeholder: "Add File",
        default: {},
        displayOptions: generateOnly,
        description:
          "Binary files from the item to upload first, each into the input that takes it (first_frame, images, video, audio_file)",
        options: [
          {
            displayName: "File",
            name: "file",
            values: [
              {
                displayName: "Input Binary Field",
                name: "binaryProperty",
                type: "string",
                default: "data",
                description: "The binary property that holds the file",
              },
              {
                displayName: "Model Input",
                name: "field",
                type: "string",
                default: "first_frame",
                description: "The input that takes the file's ID",
              },
              {
                displayName: "Input Takes a List",
                name: "list",
                type: "boolean",
                default: false,
                description:
                  "Whether the input is a list, like images; each file is added to it",
              },
            ],
          },
        ],
      },
      {
        displayName: "Generation ID",
        name: "generationId",
        type: "string",
        default: "",
        required: true,
        displayOptions: { show: { operation: ["getGeneration"] } },
        description: "The run's ID, which starts with gen_",
      },
      {
        displayName: "Input Binary Field",
        name: "binaryProperty",
        type: "string",
        default: "data",
        required: true,
        displayOptions: { show: { operation: ["uploadFile"] } },
        description: "The binary property that holds the image, video or sound",
      },
      {
        displayName: "Wait for Result",
        name: "waitForResult",
        type: "boolean",
        default: true,
        displayOptions: { show: { operation: ["generate", "getGeneration"] } },
        description:
          "Whether to wait for the run to end. Images take seconds and video a minute or more. Without it, the run comes back queued: read it later, or name a webhook.",
      },
      {
        displayName: "Max Wait (Seconds)",
        name: "maxWaitSeconds",
        type: "number",
        typeOptions: { minValue: 1, maxValue: 3600 },
        default: 600,
        displayOptions: {
          show: {
            operation: ["generate", "getGeneration"],
            waitForResult: [true],
          },
        },
        description:
          "How long to wait before returning the run as it is (still running); Get Generation picks it up later",
      },
      {
        displayName: "Download Outputs",
        name: "downloadOutputs",
        type: "boolean",
        default: true,
        displayOptions: {
          show: {
            operation: ["generate", "getGeneration"],
            waitForResult: [true],
          },
        },
        description:
          "Whether to attach what the run made as binary data (data, data_1 and on). Output links also work for 24 hours.",
      },
      {
        displayName: "Options",
        name: "options",
        type: "collection",
        placeholder: "Add Option",
        default: {},
        displayOptions: generateOnly,
        options: [
          {
            displayName: "Webhook URL",
            name: "webhook",
            type: "string",
            default: "",
            description:
              "An https URL Leap posts the signed generation.succeeded or generation.failed event to when the run ends, such as a Wait node's {{$execution.resumeUrl}}",
          },
          {
            displayName: "Idempotency Key",
            name: "idempotencyKey",
            type: "string",
            default: "",
            description:
              "A key that makes a retry return the same run instead of starting another. By default the execution, the node and the item make one.",
          },
        ],
      },
    ],
  };

  methods = {
    loadOptions: {
      /** The catalog, without a key: every model and recipe by name and ID. */
      async getModels(
        this: ILoadOptionsFunctions,
      ): Promise<INodePropertyOptions[]> {
        // SAFETY: GET /v1/public/models answers the catalog as `data`, a list of models.
        const catalog = (await this.helpers.httpRequest({
          method: "GET",
          url: `${API}/v1/public/models`,
          json: true,
        })) as {
          data: {
            id: string;
            name: string;
            modality: string;
            description: string;
          }[];
        };

        return catalog.data
          .map((model) => ({
            name: `${model.name} (${model.modality})`,
            value: model.id,
            description: model.description,
          }))
          .sort((left, right) => left.name.localeCompare(right.name));
      },
    },
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const operation = param(this, "operation", 0, "generate");
    const returned: INodeExecutionData[] = [];

    for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
      try {
        returned.push({
          ...(await run.call(this, operation, itemIndex)),
          pairedItem: { item: itemIndex },
        });
      } catch (error) {
        if (this.continueOnFail()) {
          returned.push({
            json: {
              error: error instanceof Error ? error.message : String(error),
            },
            pairedItem: { item: itemIndex },
          });

          continue;
        }

        // A failed run keeps its own message; a refused call becomes n8n's API error.
        throw error instanceof NodeOperationError
          ? new NodeOperationError(this.getNode(), error.message, {
              itemIndex,
              description: error.description ?? undefined,
            })
          : // SAFETY: NodeApiError reads a failed request's own fields (its
            // status, message and answer) off the error n8n's helper threw.
            new NodeApiError(this.getNode(), error as JsonObject, {
              itemIndex,
            });
      }
    }

    return [returned];
  }
}

/** One item through the chosen operation. */
async function run(
  this: IExecuteFunctions,
  operation: string,
  itemIndex: number,
): Promise<INodeExecutionData> {
  if (operation === "getBalance") {
    return { json: await leapRequest.call(this, "GET", "/v1/credits") };
  }

  if (operation === "uploadFile") {
    const property = param(this, "binaryProperty", itemIndex, "data");
    const id = await uploadBinary.call(this, itemIndex, property);

    return { json: await leapRequest.call(this, "GET", `/v1/files/${id}`) };
  }

  const wait = param(this, "waitForResult", itemIndex, true);

  let generation =
    operation === "getGeneration"
      ? asGeneration(
          await leapRequest.call(
            this,
            "GET",
            `/v1/generations/${param(this, "generationId", itemIndex, "")}`,
          ),
        )
      : await start.call(this, itemIndex, wait);

  if (!wait) return { json: generation };

  generation = await waitFor.call(
    this,
    generation,
    param(this, "maxWaitSeconds", itemIndex, 600),
  );

  if (generation.status === "failed" || generation.status === "canceled") {
    throw new NodeOperationError(
      this.getNode(),
      generation.status === "canceled"
        ? `Generation ${generation.id} was canceled`
        : `Generation ${generation.id} failed${generation.failure_cause ? ` (${generation.failure_cause})` : ""}: ${generation.error?.message ?? "no reason given"}`,
      { itemIndex, description: "A run that doesn't succeed isn't charged." },
    );
  }

  const download =
    generation.status === "succeeded" &&
    param(this, "downloadOutputs", itemIndex, true);

  return {
    json: generation,
    ...(download && { binary: await outputsAsBinary.call(this, generation) }),
  };
}

/** The model's input from the Input (JSON) field: text typed in, or an object from an expression. */
function inputOf(raw: string | IDataObject): IDataObject {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- n8n hands a JSON field over as typed text, or as an object when an expression fills it.
  if (typeof raw !== "string") return raw;

  // SAFETY: a parsed JSON value; the API refuses an input that isn't an object.
  return JSON.parse(raw || "{}") as IDataObject;
}

/** Starts a run: uploads the item's files, then sends the model and its input. */
async function start(
  this: IExecuteFunctions,
  itemIndex: number,
  wait: boolean,
): Promise<Generation> {
  const model = param(this, "model", itemIndex, "");
  const prompt = param(this, "prompt", itemIndex, "");

  const options = param<{ webhook?: string; idempotencyKey?: string }>(
    this,
    "options",
    itemIndex,
    {},
  );

  let input: IDataObject;

  try {
    input = inputOf(
      param<string | IDataObject>(this, "input", itemIndex, "{}"),
    );
  } catch {
    throw new NodeOperationError(
      this.getNode(),
      "Input (JSON) isn't valid JSON",
      {
        itemIndex,
      },
    );
  }

  if (prompt) input = { prompt, ...input };

  const files =
    param<{ file?: FileInput[] }>(this, "files", itemIndex, {}).file ?? [];

  for (const file of files) {
    const id = await uploadBinary.call(this, itemIndex, file.binaryProperty);
    const listed = input[file.field];

    input[file.field] = file.list
      ? [...(Array.isArray(listed) ? listed : []), id]
      : id;
  }

  const key =
    options.idempotencyKey ||
    `n8n-${this.getExecutionId()}-${this.getNode().id}-${itemIndex}`;

  return asGeneration(
    await leapRequest.call(this, "POST", "/v1/generations", {
      body: {
        model,
        input,
        ...(options.webhook && { webhook: options.webhook }),
      },
      headers: { "idempotency-key": key, ...(wait && { prefer: "wait=60" }) },
      timeout: 75_000,
    }),
  );
}
