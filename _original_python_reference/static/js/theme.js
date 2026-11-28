const toggleBtn = document.getElementById("temaToggle");
if (toggleBtn) {
  toggleBtn.addEventListener("click", () => {
    document.body.classList.toggle("light");
    localStorage.setItem("tema", document.body.classList.contains("light") ? "light" : "dark");
  });
}

window.onload = () => {
  const tema = localStorage.getItem("tema");
  if (tema === "light") document.body.classList.add("light");
};
