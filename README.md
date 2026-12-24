# Leap AI for n8n

This [n8n](https://n8n.io) community node runs Leap's models from a workflow: images with Nano Banana, GPT Image or FLUX, video with Veo, Kling or Seedance, voices with ElevenLabs, and transcripts, all with one request shape and one balance in dollars. A run that fails costs nothing.

## Install

In self-hosted n8n, open **Settings → Community Nodes → Install**. Enter `@leap-ai/n8n-nodes-leap`.

n8n Cloud requires [verification by n8n](https://docs.n8n.io/integrations/community-nodes/installation/). Until then, use the HTTP Request node with [Leap’s REST API](https://www.tryleap.ai/docs/quickstart).

## Credentials

Create a key at [app.tryleap.ai/go/api](https://app.tryleap.ai/go/api?utm_source=n8n&utm_medium=integration&utm_campaign=n8n), pick a plan on the same page (keys run on paid credit; plans start at $5 a month), then add a **Leap API** credential in n8n with the key.

## Operations

- **Generate** runs a model or recipe. Pick the model, write the prompt, and put any other input in Input (JSON), such as `{"aspect_ratio": "16:9", "duration": 5}`. Each model's inputs are listed at `https://api.tryleap.ai/v1/public/models/<id>`. Files from earlier nodes go under Files: name the binary property and the input that takes it (`first_frame`, `images`, `video`, `audio_file`), and the node uploads them first. With Wait for Result on, the node waits for the run (images take seconds, video a minute or more) and attaches what it made as binary data.
- **Get Generation** reads a run by its ID, waiting for it if you ask.
- **Upload File** stores an image, video or sound and returns its file ID.
- **Get Balance** reads what the workspace can spend.

A run still going after Max Wait comes back with status `running`; read it later with Get Generation. For long video, you can also set a Webhook URL under Options, such as a Wait node's `{{$execution.resumeUrl}}`, and Leap posts a signed event to it when the run ends.

Retries are safe: each item's run has an idempotency key made from the execution, the node and the item, so retrying returns the same run instead of starting a second.

Docs: [tryleap.ai/docs/integrations/n8n](https://www.tryleap.ai/docs/integrations/n8n?utm_source=n8n&utm_medium=integration&utm_campaign=n8n). MIT licensed.
