/**
 * Returns true if the event target is a text input element where keystrokes
 * should not be intercepted as map shortcuts.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable ||
            target.role === 'combobox' ||
            target.role === 'textbox' ||
            target.role === 'menu' ||
            target.role === 'menuitem' ||
            target.role === 'menuitemradio' ||
            target.role === 'menuitemcheckbox')
    );
}
