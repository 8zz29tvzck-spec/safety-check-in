// Used by both the app and the contact page. build.mjs puts a copy in each.
export const $ = id => document.getElementById(id);

// Text follows the phone's own size. "Larger text" adds a quarter.
export function sizeText() {
  const el = document.documentElement;
  el.style.fontSize = '';
  const n = Math.min(28, parseFloat(getComputedStyle(el).fontSize) * (localStorage.large === '1' ? 1.25 : 1));
  el.style.fontSize = `${n}px`;
  el.classList.toggle('big', n > 20.5);
}

// A change may have been saved even though no answer came back, so neither page ever says that nothing changed.
export const lost = () =>
  Object.assign(
    new Error("No connection to the server. We can't tell if that went through. Check before you try again."),
    { lost: true }
  );
// Asks the server, and gives back whatever it says, including a refusal.
export async function call(name, body, headers = {}) {
  let res;
  try {
    res = await fetch(
      `/api/${name}`,
      body
        ? { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : { headers }
    );
  } catch {
    throw lost();
  }
  if (res.status >= 500) throw lost();
  return res.json().catch(() => ({ error: 'The server had a problem. Try again.' }));
}
