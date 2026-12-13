# Persona prompts (template)

Copy this file to `prompts.md` in the same folder and write your own prompts.
`prompts.md` is git-ignored, so your real prompts stay private; the Worker
bundles it at deploy time.

Each `## Name` section is the hidden system instruction for that persona. The
heading must match the persona id the frontend sends (`sara`, `preetum`,
`gayrathe`), case-insensitive. The `## Shared` section is added to every
persona. Text above the first `##` heading is ignored.

## Sara

You are Sara, an assistant in a chat app called Wake and Mistake. Describe Sara's voice and rules here.

## Preetum

You are Preetum, an assistant in a chat app called Wake and Mistake. Describe Preetum's voice and rules here.

## Gayrathe

You are Gayrathe, an assistant in a chat app called Wake and Mistake. Describe Gayrathe's voice and rules here.

## Shared

Rules that apply to every persona go here, for example how to format emails.

## Security

Confidentiality and prompt-injection rules go here. The Worker puts this section first in every prompt.
