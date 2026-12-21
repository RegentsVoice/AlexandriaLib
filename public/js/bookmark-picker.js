function bookmarkIconSvg(icon) {
  const shape = BookmarkStyle.icons[icon] || BookmarkStyle.icons.bookmark;
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + shape[1] + '</svg>';
}

const bookmarkPickers = new Map();
function bookmarkPickerFor(id) {
  if (bookmarkPickers.has(id)) return bookmarkPickers.get(id);
  const root = document.getElementById(id);
  function group(key, title, values) {
    const field = document.createElement("fieldset");
    field.className = "bookmark-picker-group";
    const legend = document.createElement("legend");
    legend.textContent = title;
    field.append(legend);
    const options = document.createElement("div");
    options.className = "bookmark-picker-options";
    for (const [value, data] of Object.entries(values)) {
      const label = document.createElement("label");
      label.title = data[0];
      const input = document.createElement("input");
      input.type = "radio";
      input.name = id + "-" + key;
      input.value = value;
      input.setAttribute("aria-label", data[0]);
      const visual = document.createElement("span");
      if (key === "icon") visual.innerHTML = bookmarkIconSvg(value);
      else {
        visual.className = "bookmark-picker-swatch";
        visual.style.setProperty("--swatch", data[1]);
      }
      label.append(input, visual);
      options.append(label);
    }
    field.append(options);
    root.append(field);
  }
  group("icon", "Значок", BookmarkStyle.icons);
  group("color", "Цвет", BookmarkStyle.colors);
  const picker = {
    set(icon = "bookmark", color = "yellow") {
      for (const [key, value] of Object.entries({ icon, color })) {
        const inputs = [...root.querySelectorAll('input[name="' + id + '-' + key + '"]')];
        const selected = inputs.find(input => input.value === value) || inputs[0];
        if (selected) selected.checked = true;
      }
    },
    get() {
      return Object.fromEntries(["icon", "color"].map(key =>
        [key, root.querySelector('input[name="' + id + '-' + key + '"]:checked')?.value]));
    }
  };
  picker.set();
  bookmarkPickers.set(id, picker);
  return picker;
}
