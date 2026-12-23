/* RE World: register page (register.html).
   Odoo's own sign-up takes only a name, email and password. So for customers who register to order,
   the other details first go to Odoo CRM as a lead, through the same public website form as Odoo's
   /get-a-quote page. The customer then continues to Odoo's sign-up page with name and email filled in.
   Only name and email go into that address; everything else is sent in the request body. */
(function () {
  "use strict";
  const form = document.getElementById("register-form");
  if (!form) return;
  const signupUrl = new URL(form.action);
  const orderParts = form.querySelectorAll("[data-order]");
  const same = document.getElementById("same-address");
  const delivery = document.getElementById("delivery-fields");
  const error = document.getElementById("register-error");
  const button = form.querySelector('button[type="submit"]');
  const value = function (id) { return document.getElementById(id).value.trim(); };
  const ordering = function () { return form.querySelector("[data-for]:checked").value; };

  // register.html?for=parts comes from the parts page: preselect parts, and return there after sign-up.
  const fromParts = new URLSearchParams(window.location.search).get("for") === "parts";
  if (fromParts) document.getElementById("for-parts").checked = true;

  // Hidden fields are disabled, so the browser neither checks nor sends them.
  function update() {
    orderParts.forEach(function (part) { part.hidden = !ordering(); part.disabled = !ordering(); });
    delivery.hidden = same.checked;
    delivery.querySelectorAll("input").forEach(function (input) { input.disabled = same.checked; });
  }

  function address(prefix) {
    return ["street", "city", "state", "pin", "country"].map(function (part) { return value(prefix + "-" + part); }).filter(Boolean).join(", ");
  }

  // Odoo doesn't let other sites read its answer (no CORS), so this fails only when Odoo can't be reached.
  function sendDetails() {
    const lead = {
      name: "Customer registration: " + ordering() + " order – " + value("reg-company"),
      contact_name: value("reg-name"),
      partner_name: value("reg-company"),
      phone: value("reg-mobile"),
      email_from: value("reg-email"),
      description: [
        ["Ordering", ordering()],
        ["Name", value("reg-name")],
        ["Email", value("reg-email")],
        ["Mobile", value("reg-mobile")],
        ["Company", value("reg-company")],
        ["Job title", value("reg-job")],
        ["GST number", value("reg-gst").toUpperCase() || "not given"],
        ["Permanent address", address("perm")],
        ["Delivery address", same.checked ? "same as permanent address" : address("del")]
      ].map(function (line) { return line[0] + ": " + line[1]; }).join("\n")
    };
    const data = new FormData();
    Object.keys(lead).forEach(function (key) { data.append(key, lead[key]); });
    return fetch(signupUrl.origin + "/website/form/crm.lead", { method: "POST", mode: "no-cors", credentials: "omit", body: data });
  }

  function goToSignup() {
    signupUrl.search = new URLSearchParams({ redirect: fromParts ? "/re-parts" : "/my", name: value("reg-name"), login: value("reg-email") });
    window.location.href = signupUrl.href;
  }

  form.addEventListener("change", update);
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    error.hidden = true;
    if (!ordering()) { goToSignup(); return; }
    button.disabled = true; // one press, one lead
    sendDetails().then(goToSignup).catch(function () {
      error.textContent = "We couldn't send your details. Please check your connection and try again, or WhatsApp us.";
      error.hidden = false;
    }).finally(function () { button.disabled = false; });
  });
  window.addEventListener("pageshow", update); // the browser may restore earlier choices
  update();
})();
