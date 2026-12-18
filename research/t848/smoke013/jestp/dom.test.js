test("dom works in jest", () => {
  document.body.innerHTML = '<p class="x">hi</p>';
  expect(document.querySelector(".x").textContent).toBe("hi");
  expect(getComputedStyle(document.querySelector("p")).display).toBe("block");
});
