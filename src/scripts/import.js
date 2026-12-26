/* The form of the import page: preview what would be done, and then do it */
const form = document.getElementById("import");
const apply = document.getElementById("apply");
const result = document.getElementById("result");

function element(tag, text, className = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

function addList(title, items) {
  if (items.length) {
    const list = element("ul", "", "import-list");
    list.append(...items.map((item) => element("li", item)));
    result.append(element("h2", title, "import-title"), list);
  }
}

async function send(action) {
  const body = new FormData(form);
  body.set("action", action);
  form.inert = true;

  try {
    const response = await fetch("/_import", { method: "POST", body });
    const data = await response.json();
    const done = action === "import";

    result.replaceChildren();

    if (data.error) {
      apply.disabled = true;
      result.append(element("p", data.error, "import-error"));
      return;
    }

    const title = done ? `Imported from ${data.format}.` : `${data.format} file. Nothing was changed yet.`;
    result.append(element("p", title, "import-title"));

    if (done) {
      result.append(await resumeLink(data.resume));
    }

    addList("Please check", data.notes);
    addList(done ? "New or updated files" : "Files to create or update", data.files);
    addList("Private values, out of Git", data.privateNames.map((name) => `$private.${name}`));
    addList("Already in the library, not changed", data.existing);
    addList(done ? "Example files deleted" : "Example files to delete", data.removed);
    apply.disabled = done;
    if (done) {
      await updateExamples();
    }
  } catch (error) {
    result.replaceChildren(element("p", `Something failed: ${error.message}`, "import-error"));
  } finally {
    form.inert = false;
  }
}

/** The site is being built with the new files, so wait for the page */
async function resumeLink(name) {
  const url = `/resumes/${name}/`;

  for (let i = 0; i < 40; i++) {
    if ((await fetch(url, { cache: "no-store" })).ok) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  const link = element("a", "Open the new resume", "import-link");
  link.href = url;
  return link;
}

async function updateExamples() {
  const { examples } = await (await fetch("/_import", { cache: "no-store" })).json();
  const label = document.getElementById("examples");
  const checkbox = label.querySelector("input");
  label.hidden = !examples;
  label.querySelector("span").textContent = examples;
  checkbox.disabled = !examples;
  checkbox.checked = !!examples;
}

updateExamples();
form.addEventListener("submit", (event) => {
  event.preventDefault();
  send("preview");
});
apply.addEventListener("click", () => send("import"));
form.addEventListener("change", () => {
  apply.disabled = true; // Preview again
  result.replaceChildren();
});
