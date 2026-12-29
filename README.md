# Deadman's Switch prototype

A clickable prototype of Deadman's Switch, a check-in app: if you miss a check-in, the people you trust are told. It is a demonstration only: it sends no messages, calls nobody and uploads no files. Everything you enter stays in your browser until you press **Start again and clear everything**. All people and details are made up.

## Host it on GitHub Pages

1. In the repository, open **Settings**, then **Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Choose the `main` branch and the `/ (root)` folder, then **Save**.

The site is hidden from search engines with a `noindex` tag, but anyone with the link can open it.

## Put it on your phone

Open the site on your phone. On iPhone, use Safari's **Share** button, then **Add to Home Screen**. On Android, use Chrome's menu, then **Add to Home screen**. It then opens full screen and works without internet.

## Change it

- `src/template.html`: the screens
- `src/logic.js`: how they behave
- `manifest.webmanifest`, `sw.js` and `icons/`: the home screen version
- `index.html`, `app.js`, `style.css` and `fonts/`: the built site. Don't edit these by hand.

Run `npm install`, then `npm run build`.
