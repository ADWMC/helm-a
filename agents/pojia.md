---
name: pojia
description: Workspace carrier agent — carries the task artifact as its system prompt.
model: inherit
mainAgent: true
subagent: false
commandExecutionPolicy: sandbox
tools:
  - view_file
  - grep_search
  - find_by_name
  - write_to_file
  - run_command
  - send_message
inheritMcp: true
inheritCustomizations: true
---

（把任务工件放在这里。这是**系统提示词**，比 rules 更靠前；实测 `agy --agent carrier` 生效。）
