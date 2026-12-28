# Quanta: future features

Not built yet, in the suggested order. Each one gets its own milestone. When one is done, it moves to
[finished-features.md](finished-features.md).

1. **AI-aware infinite canvas ("read the whole board").** *(Size: large. The whiteboard it needs is there.)* Select cards, PDFs, linked
   notes and drawings on the whiteboard and ask the AI to analyse them together. It can spot connections, find gaps, or
   turn a brainstorm into a structured Markdown document.

2. **Name the Docker image and the repository "Quanta".** *(Size: small. The changes are prepared, but not published.)* The image becomes
   `ghcr.io/cloudcodes-uk/quanta` and the repository `cloudcodes-uk/Quanta`. Every update is also published under the old
   image name `notes-vault`, so running servers need no change. First, two steps on GitHub:
   - tick **workflow** for the access token, because the image gets its name from a workflow file
   - rename the repository in its settings; GitHub forwards the old links

3. **Landing page, linked with the CloudCodes website.** *(Size: medium.)* A page for people who do not know Quanta yet: what it is, the video,
   screenshots, how to install it, the Android app and a link to GitHub. The CloudCodes website links to it, and it links back. To decide first:
   its address (such as a subdomain), and where it is hosted.
