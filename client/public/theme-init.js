// Tema React yüklənməmişdən əvvəl tətbiq olunsun ki, qaranlıq rejimdə ağ "yanıb-sönmə" olmasın.
(function () {
  try {
    var t = localStorage.getItem("theme");
    if (t === "dark" || (!t && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
      document.documentElement.classList.add("dark");
    }
  } catch (e) {}
})();
