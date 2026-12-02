# claude-mods

Mods for [Claude Code](https://code.claude.com): small plugins that change its interface or behaviour.

| Mod | What it does |
| --- | --- |
| [eng-coach](eng-coach/) | English coach for non-native writers: after each English prompt, a Haiku side call shows a corrected version as a word diff above the prompt, with a tip, weekly stats, a mistake notebook and review drills. Nothing enters the main conversation; `/eng off` costs zero tokens. |

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install eng-coach --marketplace onertipaday/claude-mods
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session).

From a shell:

```
claude plugin install eng-coach --marketplace onertipaday/claude-mods
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `onertipaday/claude-mods`, then Add plugin.
