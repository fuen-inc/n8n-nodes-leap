import type {
  IDataObject,
  IExecuteFunctions,
  IHttpRequestMethods,
  INodeExecutionData,
} from "n8n-workflow";
import { NodeOperationError, sleep } from "n8n-workflow";

export const API = "https://api.tryleap.ai";

/** A run, as the API answers it. */
export type Generation = IDataObject & {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "canceled";
  output: { type: string; url: string; content_type: string }[];
  error: { message: string } | null;
  failure_cause: string | null;
};

/** Where an upload's bytes go, as `POST /v1/uploads` answers it. */
type Upload = {
  id: string;
  upload_url: string;
  upload_method: IHttpRequestMethods;
  upload_headers: IDataObject;
};

/** A generation, from an answer to `POST /v1/generations` or `GET /v1/generations/{id}`. */
export function asGeneration(answer: IDataObject): Generation {
  // SAFETY: those two routes answer a generation (the API's OpenAPI schema
  // `Generation`), which always has these fields; an error is a non-2xx
  // status, which httpRequest throws before this is reached.
  return answer as Generation;
}

/**
 * A parameter of the node, read as the type its description declares,
 * which `fallback` has too.
 */
export function param<T extends string | number | boolean | object>(
  fns: IExecuteFunctions,
  name: string,
  itemIndex: number,
  fallback: T,
): T {
  // SAFETY: n8n checks each parameter against the type the node's
  // description declares for it before execute runs, and every call passes
  // a fallback of that type.
  return fns.getNodeParameter(name, itemIndex, fallback) as T;
}

const FINISHED = ["succeeded", "failed", "canceled"];

/** Calls Leap's REST API with the node's key. */
export async function leapRequest(
  this: IExecuteFunctions,
  method: IHttpRequestMethods,
  path: string,
  options: {
    body?: IDataObject;
    raw?: { bytes: Buffer; type: string };
    headers?: IDataObject;
    qs?: IDataObject;
    timeout?: number;
  } = {},
): Promise<IDataObject> {
  const answer = await this.helpers.httpRequestWithAuthentication.call(
    this,
    "leapApi",
    {
      method,
      url: `${API}${path}`,
      headers: {
        ...(options.raw && { "content-type": options.raw.type }),
        ...options.headers,
      },
      ...(options.qs && { qs: options.qs }),
      ...(options.raw
        ? { body: options.raw.bytes, json: false }
        : { body: options.body, json: true }),
      ...(options.timeout && { timeout: options.timeout }),
    },
  );

  // SAFETY: every route this calls answers a JSON object; n8n hands a JSON
  // answer over parsed and a raw-body one as its text.
  return (
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- n8n gives a raw-body answer as text and a JSON one parsed; this is the boundary that tells them apart.
    (typeof answer === "string" ? JSON.parse(answer) : answer) as IDataObject
  );
}

/**
 * Stores an item's binary file in the workspace and returns its ID. An
 * image goes up in one request; a video or a sound in three: start an
 * upload of its exact size, PUT the bytes where the answer says, complete.
 */
export async function uploadBinary(
  this: IExecuteFunctions,
  itemIndex: number,
  property: string,
): Promise<string> {
  const meta = this.helpers.assertBinaryData(itemIndex, property);
  const bytes = await this.helpers.getBinaryDataBuffer(itemIndex, property);
  const type = meta.mimeType;

  if (type.startsWith("image/")) {
    const file = await leapRequest.call(this, "POST", "/v1/files", {
      raw: { bytes, type },
      ...(meta.fileName && { qs: { filename: meta.fileName } }),
    });

    return String(file["id"]);
  }

  if (!type.startsWith("video/") && !type.startsWith("audio/")) {
    throw new NodeOperationError(
      this.getNode(),
      `The file in "${property}" is ${type}; Leap takes images, videos and sounds.`,
      { itemIndex },
    );
  }

  const started = await leapRequest.call(this, "POST", "/v1/uploads", {
    body: {
      content_type: type,
      bytes: bytes.length,
      ...(meta.fileName && { filename: meta.fileName }),
    },
  });

  // SAFETY: POST /v1/uploads answers an upload (the API's OpenAPI schema
  // `Upload`), whose method is always PUT.
  const upload = started as Upload;

  await this.helpers.httpRequest({
    method: upload.upload_method,
    url: upload.upload_url,
    headers: upload.upload_headers,
    body: bytes,
    json: false,
  });

  const file = await leapRequest.call(
    this,
    "POST",
    `/v1/uploads/${upload.id}/complete`,
    { body: {} },
  );

  return String(file["id"]);
}

/**
 * Reads a run until it ends or `maxWaitSeconds` pass, each read held open
 * for up to a minute. A run still going at the end comes back as it is,
 * so a workflow can read it later with Get Generation.
 */
export async function waitFor(
  this: IExecuteFunctions,
  generation: Generation,
  maxWaitSeconds: number,
): Promise<Generation> {
  const deadline = Date.now() + maxWaitSeconds * 1000;
  let current = generation;

  while (!FINISHED.includes(current.status) && Date.now() < deadline) {
    const wait = Math.max(
      1,
      Math.min(60, Math.round((deadline - Date.now()) / 1000)),
    );

    current = asGeneration(
      await leapRequest.call(this, "GET", `/v1/generations/${current.id}`, {
        headers: { prefer: `wait=${wait}` },
        timeout: (wait + 15) * 1000,
      }),
    );

    // A read that came back at once is not waiting: give the run a moment.
    if (!FINISHED.includes(current.status)) await sleep(2000);
  }

  return current;
}

/** The run's files as the item's binary data: `data`, then `data_1`, `data_2`. */
export async function outputsAsBinary(
  this: IExecuteFunctions,
  generation: Generation,
): Promise<INodeExecutionData["binary"]> {
  const binary: NonNullable<INodeExecutionData["binary"]> = {};

  for (const [index, output] of generation.output.entries()) {
    const response = await this.helpers.httpRequest({
      method: "GET",
      url: output.url,
      encoding: "arraybuffer",
      returnFullResponse: true,
    });

    const extension = output.content_type.split("/")[1]?.split(";")[0] ?? "bin";

    binary[index === 0 ? "data" : `data_${index}`] =
      await this.helpers.prepareBinaryData(
        Buffer.from(response.body),
        `${generation.id}-${index}.${extension === "jpeg" ? "jpg" : extension}`,
        output.content_type,
      );
  }

  return binary;
}
