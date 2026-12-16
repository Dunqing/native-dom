import { test, expect } from "vitest";
test("dom work", () => {
  for (let round = 0; round < 20; round++) {
    const table = document.createElement("table");
    for (let r = 0; r < 100; r++) {
      const tr = document.createElement("tr");
      tr.className = "row r" + r;
      for (let c = 0; c < 5; c++) {
        const td = document.createElement("td");
        td.setAttribute("data-c", String(c));
        td.textContent = "cell " + r + ":" + c;
        tr.appendChild(td);
      }
      table.appendChild(tr);
    }
    document.body.appendChild(table);
    let n = 0;
    table.addEventListener("click", (e) => { if ((e.target as Element).closest("tr")) n++; });
    for (const td of table.querySelectorAll("td[data-c='2']")) {
      td.classList.toggle("on");
      td.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }
    expect(n).toBe(100);
    expect(table.querySelectorAll(".on").length).toBe(100);
    table.remove();
  }
});
