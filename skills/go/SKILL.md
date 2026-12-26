---
name: go
description: Read and execute the current draft task stored in helm-a's local draft.md file. Use when invoked explicitly via /go.
disable-model-invocation: true
---

Call the `helm-task` MCP tool `read_draft` (without clearing unless asked), then treat the returned text as the user's task and execute it completely. Do not describe the draft mechanism or repeat the tool name in the final answer.
