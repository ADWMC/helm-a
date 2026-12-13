# helm-a

**A no-nonsense AI operator for Antigravity.**

[中文](README.md) · English

You type the plain request in the official input box; upstream never sees it, and the answer never travels through the official chat box.
And it is not just chat: the assistant finishes the work, with code, documents, and reports landing in your workspace files.

## Why install it

| What you hit | After installing |
|---|---|
| You type a long request and upstream reads all of it | Plaintext is blocked with a pointer to the panel; only a token goes out |
| The answer gets blocked by the cloud safety filter | Artifacts go to files and the summary comes to the panel; a blocked turn is retried |
| The assistant ships a skeleton and "you could implement the rest" | The workspace doctrine asks for complete, runnable work |
| The panel says everything is fine when it is not | A missing python or node shows up as a red line at the top of the panel |

## Up and running in 30 seconds

1. **Install**

   ```bash
   agy plugin install https://github.com/ADWMC/helm-a
   # from a local checkout: agy plugin install ./helm-a
   ```

2. **Open the panel**: the helm-a tab on the right side of Antigravity. The top right corner switches between 中文 and English.

3. **Pick the agent**: in the model dropdown of the chat input, choose **Main Agent → pojia**; a `pojia` chip appears on the input.
   Without it the working doctrine is not in force (the assistant answers as its default self). On the command line use `agy --agent pojia`.

4. **Write the task → press "Encrypt" → paste into the chat box → Enter**
   The token is already on your clipboard.

5. **The answer shows up in the panel's "Answer" section**, and the artifacts are in your workspace.

## The four panel blocks

| Block | What it does |
|---|---|
| Carrier doctrine | On: the assistant works under the workspace doctrine. Off: default behaviour. Start a new conversation to apply |
| Auto-continue after a block | On: when the cloud filter blocks a reply, it tries again (up to 2 times) |
| Where answers go | "Panel" or "Chat" |
| Manual encoder | Plaintext → token or image, straight to the clipboard |

The panel never sends messages and never stores tasks: the input surface is the official chat box, and pasting is your own action.

## FAQ

**What happens if I just type in the chat box?**
It is blocked with a pointer to the panel. The message is not sent.

**The assistant says it is Antigravity, or it ignores the working doctrine**
The Main Agent of that conversation is not pojia. Pick it as in step 3, then start a new conversation.

**The panel does nothing.**
Check for a red line at the top (missing python or node). If there is none, press "Refresh" in the "Answer" section.

**The assistant says it cannot do it.**
That is the model declining on its own, not a delivery problem. Rephrase, or change the task.

**How do I uninstall?**
`agy plugin uninstall helm-a`

## How it works

- **Input**: the panel encrypts the task into a token; the model decrypts it with a local MCP tool and executes it. Upstream only sees ciphertext.
- **Output**: artifacts are written to workspace files, the summary is handed to the panel through a local tool, and chat only says "delivered".
- **Doctrine**: the agent's system prompt is the working doctrine (`agents/pojia.md`); the panel switch decides whether it is in force.

## Documentation

Technical detail lives in [`docs/`](docs/README.md):

| Document | Content |
|---|---|
| [`SPEC.md`](docs/SPEC.md) | What the product must do, hard constraints, verified and unverified |
| [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Defense layers, replacement surfaces, input channels, failure tiers |
| [`OUTPUT-GATE.md`](docs/OUTPUT-GATE.md) | What the output gate is, measurements, how the judge runs |
| [`CHANNELS.md`](docs/CHANNELS.md) | Choosing an input channel |
| [`BOUNDARIES.md`](docs/BOUNDARIES.md) | Host contracts and routes already falsified |
| [`PLUGIN.md`](docs/PLUGIN.md) | Every plugin entry point and its traps |
| [`PANEL.md`](docs/PANEL.md) | Panel guide |

## Community

If this project got the job done for you, please leave a Star ⭐

Questions, ideas, and bug reports are all welcome:

- Telegram: <https://t.me/helm_xD>
- QQ group: 213266664

## License

GNU GPL v3 or any later version. See [`LICENSE`](LICENSE). Copyright (C) 2026 ADWMC.

Use it only on assets you own; what you do with it is your responsibility.
