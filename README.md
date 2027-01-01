# Leap AI for n8n

This [n8n](https://n8n.io) community node runs Leap's models from a workflow: images with Nano Banana, GPT Image or FLUX, video with Veo, Kling or Seedance, voices with ElevenLabs, and transcripts, all with one request shape and one balance in dollars. A run that fails costs nothing.

## Install

n8n verified the Leap AI node. You can install it from the canvas on n8n Cloud and in self-hosted n8n. Only an instance owner or an admin can install a node.

1. Open a workflow that has a trigger. In an empty workflow, the search shows only triggers.
2. Select **+** on the canvas.
3. Search for `Leap`, then select **Leap AI**.
4. Select **Install node**.

If you cannot find Leap AI on n8n Cloud, the instance owner can turn on **Verified community nodes**. This setting is in **Instance settings** in the [n8n Cloud console](https://docs.n8n.io/deploy/use-n8n-cloud/use-the-cloud-console), also called the Admin Panel.

If Leap AI still does not show, the instance needs a restart. A restart stops all workflows that run at that time, and the instance is offline for a short time. When no workflow runs, select **Restart** in **Instance settings**.

In self-hosted n8n, you can also install the node from npm:

1. Open **Instance settings → Community nodes**, then select **Install**.
2. Enter `@leap-ai/n8n-nodes-leap`.
3. Read the risk notice. To accept it, select **I understand the risks of installing unverified code from a public source.**
4. Select **Install**.

## Credentials

Create a key at [app.tryleap.ai/go/api](https://app.tryleap.ai/go/api?utm_source=n8n&utm_medium=integration&utm_campaign=n8n), add credit on the same page (keys run on paid credit; $5 is enough), then add a **Leap API** credential in n8n with the key.

## Operations

- **Generate** runs a model or recipe. Pick the model, write the prompt, and put any other input in Input (JSON), such as `{"aspect_ratio": "16:9", "duration": 5}`. Each model's inputs are listed at `https://api.tryleap.ai/v1/public/models/<id>`. Files from earlier nodes go under Files: name the binary property and the input that takes it (`first_frame`, `images`, `video`, `audio_file`), and the node uploads them first. With Wait for Result on, the node waits for the run (images take seconds, video a minute or more) and attaches what it made as binary data.
- **Get Generation** reads a run by its ID, waiting for it if you ask.
- **Upload File** stores an image, video or sound and returns its file ID.
- **Get Balance** reads what the workspace can spend.

A run still going after Max Wait comes back with status `running`; read it later with Get Generation. For long video, you can also set a Webhook URL under Options, such as a Wait node's `{{$execution.resumeUrl}}`, and Leap posts a signed event to it when the run ends.

Retries are safe: each item's run has an idempotency key made from the execution, the node and the item, so retrying returns the same run instead of starting a second.

Docs: [tryleap.ai/docs/integrations/n8n](https://www.tryleap.ai/docs/integrations/n8n?utm_source=n8n&utm_medium=integration&utm_campaign=n8n). MIT licensed.
