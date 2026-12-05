import { AnyOf } from "../AnyOf.js";
import { getDataFrom } from "../helpers/Utility.js";
import { createDragDrop, renderTemplate } from "../helpers/Compat.js";
import { needsTrust, trustCode } from "../helpers/UserCode.js";

/**
 * Content of the AnyOf sheet (AnyOfItemSheet): what it matches (items / actors next to the crafter), the code and a
 * drop area to test it with an item or an actor. The code and the switch are saved by the sheet's form on change.
 */
export class AnyOfSheet {
    app;
    item;
    /** the item or actor dropped to test the code, kept between renders */
    checkItem?;

    constructor(app) {
        this.app = app;
        this.item = app.document;
    }

    get editable(): boolean {
        return !!this.app.isEditable;
    }

    async renderBody(): Promise<string> {
        const anyOf = new AnyOf(this.item);
        const forActors = anyOf.target === "actors";
        // a test item of the other kind no longer fits after the switch
        if (this.checkItem && (this.checkItem.documentName === "Actor") !== forActors) {
            this.checkItem = undefined;
        }
        let macroResult: MacroResult<boolean> = {value: true};
        if (this.checkItem) {
            macroResult = forActors
                ? await anyOf.executeActorMacro(this.checkItem, this.checkItem.getActiveTokens?.(true, true)?.[0], game["user"]?.character)
                : await anyOf.executeMacro(this.checkItem);
        }
        return renderTemplate('modules/beavers-crafting/templates/anyof-sheet.hbs',
            {anyOf, forActors, editable: this.editable, checkItem: this.checkItem, macroResult,
                needsTrust: game["user"]?.isGM && needsTrust("anyOf", this.item)});
    }

    attach(content: HTMLElement) {
        $(content).find('button.test').on("click", () => this.app.render());
        $(content).find('button.trust-code').on("click", () => trustCode(this.item));
        createDragDrop({
            dropSelector: ".drop-area",
            permissions: {drop: () => true},
            callbacks: {drop: this._onDrop.bind(this)},
        }).bind(content);
    }

    async _onDrop(e) {
        const data = getDataFrom(e);
        const forActors = new AnyOf(this.item).target === "actors";
        if (data?.type === (forActors ? "Actor" : "Item")) {
            this.checkItem = await fromUuid(data.uuid);
        }
        this.app.render();
    }
}
