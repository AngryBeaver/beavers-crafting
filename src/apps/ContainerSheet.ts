import { Container } from "../Container.js";
import { getDataFrom } from "../helpers/Utility.js";
import { createDragDrop, renderTemplate } from "../helpers/Compat.js";

/**
 * Content of the container sheet (ContainerItemSheet): the mode (saved by the sheet's form, like an AnyOf's "Matches"),
 * the contents and a drop area to put items in. The contents are other items: changing them does not touch the
 * container, so the sheet is drawn again by hand.
 */
export class ContainerSheet {
    app;
    item;
    container: Container;

    constructor(app) {
        this.app = app;
        this.item = app.document;
        this.container = new Container(this.item);
    }

    get editable(): boolean {
        return !!this.app.isEditable;
    }

    async renderBody(): Promise<string> {
        return renderTemplate("modules/beavers-crafting/templates/container-sheet.hbs", {
            container: this.container,
            contents: await this.container.getContents(),
            editable: this.editable,
        });
    }

    attach(content: HTMLElement) {
        const html = $(content);
        const render = () => this.app.render();
        const row = (e) => $(e.currentTarget).closest(".content-item");
        const contentItem = async (e) => fromUuid(row(e).data("uuid")) as Promise<any>;

        html.find(".item-edit").on("click", async (e) => {
            (await contentItem(e))?.sheet.render(true);
        });

        if (!this.editable) return;

        html.find(".item-delete").on("click", async (e) => {
            await (await contentItem(e))?.delete();
            render();
        });

        html.find(".item-remove").on("click", async (e) => {
            await this.container.removeContent(row(e).data("id"));
            render();
        });

        const changeQuantity = async (e, delta: number) => {
            const item = await contentItem(e);
            if (!item) return;
            const attribute = beaversSystemInterface.itemQuantityAttribute;
            const quantity = beaversSystemInterface.objectAttributeGet(item, attribute, 0) + delta;
            if (quantity < 1) return;
            const update = {};
            beaversSystemInterface.objectAttributeSet(update, attribute, quantity);
            await item.update(update);
            render();
        };
        html.find(".quantity-plus").on("click", (e) => changeQuantity(e, 1));
        html.find(".quantity-minus").on("click", (e) => changeQuantity(e, -1));

        const drop = html.find(".bc-drop");
        drop.on("dragover", () => drop.addClass("over"));
        drop.on("dragleave drop", () => drop.removeClass("over"));
        createDragDrop({
            dropSelector: ".bc-drop",
            permissions: {drop: () => true},
            callbacks: {drop: this._onDrop.bind(this)},
        }).bind(content);
    }

    async _onDrop(e) {
        const data = getDataFrom(e);
        if (data?.type !== "Item") return;
        const item: any = await fromUuid(data.uuid);
        if (!item) return;
        await this.container.addContent(item);
        this.app.render();
    }
}
