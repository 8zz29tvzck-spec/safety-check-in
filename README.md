# Safety check-in prototype

A clickable prototype of a safety check-in app. It is a demonstration only: it sends no messages, calls nobody and uploads no files. Everything you enter stays in the browser tab and is lost when you reload. All people and details are made up.

## Host it on GitHub Pages

1. In the repository, open **Settings**, then **Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Choose the `main` branch and the `/ (root)` folder, then **Save**.

The site is hidden from search engines with a `noindex` tag, but anyone with the link can open it.

## Change it

- `src/template.html`: the screens
- `src/logic.js`: how they behave
- `index.html`, `app.js`, `style.css` and `fonts/`: the built site. Don't edit these by hand.

Run `npm install`, then `npm run build`.
