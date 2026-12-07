/**
 * Recipe macros come in two forms:
 *  - old: a function body, it runs when the crafting starts
 *  - new: one object with a handler per moment:
 *    { start(){}, requiredChosen(component){}, inputChosen(component){}, resultChosen(component){}, finish(success){} }
 * In both, result, actor and recipeData can be used.
 */
import { compileObject } from "./UserCode.js";

const PARAMS = ["result", "actor", "recipeData"];

/** new form: the whole text is one object. Decided by compiling only, nothing runs. */
export function isHandlerMacro(code: string | undefined): boolean {
    if (!code) return false;
    const withoutComments = code.replace(/^(\s*(\/\/[^\n]*(\n|$)|\/\*[\s\S]*?\*\/))*\s*/, "");
    if (!withoutComments.startsWith("{")) return false;
    try {
        compileObject(PARAMS, code);
        return true;
    } catch (e) {
        // a block of statements, the old form
        return false;
    }
}
