const message = document.querySelector<HTMLElement>("[role=alert]")!;
const form = document.querySelector<HTMLFormElement>("#passkey")!;
const signup = form.getAttribute("action") === "/identity/signup";

if (
  !window.PublicKeyCredential?.prototype.toJSON ||
  (signup && !PublicKeyCredential.parseCreationOptionsFromJSON) ||
  (!signup && !PublicKeyCredential.parseRequestOptionsFromJSON)
) {
  message.textContent =
    "Passkeys are not supported in this browser. Try a current browser on a secure connection.";
} else {
  const button = form.querySelector("button")!;
  button.disabled = false;

  form.onsubmit = async (event) => {
    event.preventDefault();
    button.disabled = true;
    message.textContent = "";

    let credential;
    try {
      const response = await fetch(form.action + "/options", {
        method: "POST",
      });
      if (!response.ok) throw response;
      const options = await response.json();

      if (signup) {
        credential = await navigator.credentials.create({
          publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
        });
      } else {
        credential = await navigator.credentials.get({
          publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
        });
      }

      if (!credential) throw new Error("No passkey returned");
      const verification = await fetch(form.action, {
        body: JSON.stringify(credential),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!verification.ok) throw verification;
      location.replace("/identity/accounts");
    } catch (error) {
      if (error instanceof Response && error.status === 409) {
        message.textContent = "Sign out before signing in as someone else.";
      } else if (
        error instanceof DOMException &&
        error.name === "NotAllowedError"
      ) {
        message.textContent =
          "Passkey request canceled or timed out. Try again.";
      } else if (signup && credential) {
        message.textContent =
          "Sign-up could not be confirmed. If your passkey was saved, try logging in with it.";
      } else {
        message.textContent = "Could not sign in. Please start sign-in again.";
      }
    } finally {
      button.disabled = false;
    }
  };
}
