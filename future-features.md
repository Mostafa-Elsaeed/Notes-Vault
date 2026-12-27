# Quanta: future features

Not built yet, in the suggested order. Each one gets its own milestone. When one is done, it moves to
[finished-features.md](finished-features.md).

1. **AI-aware infinite canvas ("read the whole board").** *(Size: large. The whiteboard it needs is there.)* Select cards, PDFs, linked
   notes and drawings on the whiteboard and ask the AI to analyse them together. It can spot connections, find gaps, or
   turn a brainstorm into a structured Markdown document.

2. **Name the Docker image and the repository "Quanta".** *(Size: small. The changes are prepared, but not published.)* The image becomes
   `ghcr.io/mostafa-elsaeed/quanta` and the repository `Mostafa-Elsaeed/Quanta`. Every update is also published under the old
   image name `notes-vault`, so running servers need no change. First, two steps on GitHub:
   - tick **workflow** for the access token, because the image gets its name from a workflow file
   - rename the repository in its settings; GitHub forwards the old links
