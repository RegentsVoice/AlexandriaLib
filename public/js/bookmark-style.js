 
(function (root, factory) {
  const style = factory();
  if (typeof module === "object" && module.exports) module.exports = style;
  else root.BookmarkStyle = style;
})(globalThis, function () {
  const icons = {
    bookmark: ["Закладка", '<path d="M6 4h12v17l-6-4-6 4z"/>'],
    star: ["Звезда", '<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9z"/>'],
    heart: ["Сердце", '<path d="M20.5 8.5c0 4.5-8.5 11-8.5 11S3.5 13 3.5 8.5a4.5 4.5 0 0 1 8.5-2 4.5 4.5 0 0 1 8.5 2z"/>'],
    flag: ["Флаг", '<path d="M5 21V4m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0"/>'],
    pin: ["Метка", '<path d="M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 1 1 14 0z"/><circle cx="12" cy="9" r="2"/>'],
    book: ["Книга", '<path d="M12 6c-3-2-6-2-9-1v13c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zm0 0v13"/>'],
    bulb: ["Идея", '<path d="M9 17h6m-5 3h4m-6-6a7 7 0 1 1 8 0l-1 2H9z"/>'],
    pencil: ["Карандаш", '<path d="m4 20 1-5L16 4l4 4L9 19zM14 6l4 4"/>'],
    diamond: ["Ромб", '<path d="m12 3 9 9-9 9-9-9z"/>'],
    circle: ["Круг", '<circle cx="12" cy="12" r="8"/>']
  };
  const colors = {
    yellow: ["Жёлтый", "#e6bc42", "#f6d85f"],
    green: ["Зелёный", "#62af78", "#96d5a5"],
    blue: ["Синий", "#5da8db", "#94c8ed"],
    pink: ["Розовый", "#da79a2", "#efa8c5"],
    red: ["Красный", "#d85050", "#f3a5a5"],
    orange: ["Оранжевый", "#db8332", "#f5bb81"],
    teal: ["Бирюзовый", "#279789", "#83d1c5"],
    cyan: ["Голубой", "#399bb5", "#8bd5e6"],
    brown: ["Коричневый", "#9d704b", "#d9b495"],
    gray: ["Серый", "#858995", "#c5c8d0"]
  };
  return { icons, colors };
});
