/**
 * OpenShift Airgap Architect - Button Component
 *
 * The one button primitive. Colours come from the --btn-* theme tokens in styles.css; the contract
 * (semantics, states, light/dark values) is docs/DESIGN_SYSTEM.md "Buttons".
 * Variants: primary (filled blue), secondary (tinted blue surface + blue border; the default),
 * tertiary (link-style minor action), destructive (filled red; "danger" is accepted as an alias).
 *
 * @author Bill Strauss
 *
 * Developed with AI assistance from Claude (Anthropic) and Cursor AI.
 */
import React from "react";

const VARIANT_CLASS = {
  primary: "primary",
  secondary: "ghost",
  ghost: "ghost",
  tertiary: "tertiary",
  destructive: "danger",
  // Alias: call sites wrote variant="danger" and silently got a neutral secondary (Mirroring's Stop run).
  danger: "danger"
};

/** Button with restrained hover lift / press feedback (pointer devices; none under reduced motion). */
function Button({
  variant = "secondary",
  type = "button",
  disabled = false,
  onClick,
  children,
  className = "",
  "aria-label": ariaLabel,
  style,
  ...rest
}) {
  const variantClass = VARIANT_CLASS[variant] || "ghost";

  return (
    <button
      type={type}
      className={`${variantClass} ${className}`.trim()}
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
      style={{ userSelect: "none", ...(style || {}) }}
      {...rest}
    >
      {children}
    </button>
  );
}

export default Button;
