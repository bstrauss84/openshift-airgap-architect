/**
 * OpenShift Airgap Architect - the bottom Back / Next footer shared by the workflows (v2.4.0, U3).
 *
 * Extracted from Upgrade's step footer without changing how it looks or behaves; Mirroring uses it too (U4). It
 * knows nothing about steps, tabs or readiness: the caller decides what Back and Next do, their labels, whether Next is
 * refused and why. What the footer owns:
 *  - one always-visible place for the reason Next is refused (or any other notice), announced politely (role=status);
 *    a refused Next points at it with aria-describedby;
 *  - keyboard focus never falls to the page (DOC-232): when Next is activated from the button and, after the move,
 *    Next is gone (last step) or refused, focus moves to Back; focus the user put elsewhere is never taken.
 *  - Back is optional: a first step with nothing before it shows Next only (Mirroring, owner decision 2026-12-07).
 * Raw button classes are used on purpose: this is a shared component (docs/DESIGN_SYSTEM.md "Buttons"), and Back
 * needs a ref for the focus rule above.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useLayoutEffect, useRef } from "react";

/**
 * @param {object} props
 * @param {{ label: React.ReactNode, onClick: () => void } | null} [props.back]             Back, Return to Home, …; omitted where there is none (Mirroring's first tab)
 * @param {{ label: React.ReactNode, onClick: () => void, refusedReason?: string|null } | null} [props.next]  omitted on the last step
 * @param {string} [props.status]      text for the status line (a notice or the refused reason); empty hides it
 * @param {string} props.statusId      id of the status line (unique on the page)
 * @param {React.ReactNode} [props.extra] further actions shown before Next (Install's "Back to Blueprint", v2.4.0 U5d-2)
 * @param {string} [props.className]   workflow-specific class, added to `footer step-footer`
 * @param {string} [props.ariaLabel]
 */
export default function StepFooter({ back = null, next = null, extra = null, status = "", statusId, className = "", ariaLabel = "Step navigation" }) {
  const footerRef = useRef(null);
  const backRef = useRef(null);
  const advancedFromNext = useRef(false);
  useLayoutEffect(() => {
    if (!advancedFromNext.current) return;
    advancedFromNext.current = false;
    const active = document.activeElement;
    const footer = footerRef.current;
    if (active && active !== document.body && active.isConnected && !footer?.contains(active)) return; // focus went elsewhere on purpose
    if (active && footer?.contains(active) && !active.disabled) return; // still on a usable footer control
    backRef.current?.focus({ preventScroll: true });
  });
  const goNext = (e) => {
    // Only when the button itself had focus (keyboard, or a click that focused it): never steal focus otherwise.
    advancedFromNext.current = document.activeElement === e.currentTarget;
    next.onClick();
  };
  const refused = Boolean(next?.refusedReason);
  return (
    <footer ref={footerRef} className={`footer step-footer${className ? ` ${className}` : ""}`} aria-label={ariaLabel}>
      {back ? <button ref={backRef} type="button" className="ghost" onClick={back.onClick}>{back.label}</button> : null}
      <div className="footer-spacer" />
      <span className="step-footer-status" id={statusId} role="status" aria-live="polite">{status || ""}</span>
      {extra}
      {next ? <button type="button" className="primary" disabled={refused} aria-describedby={refused ? statusId : undefined} onClick={goNext}>{next.label}</button> : null}
    </footer>
  );
}
