import {
  CRAFTING_HOOKS, type CraftingHookRow, deleteHookRow, getHookRows, isBuiltin, builtinTooltip, isChanged, saveHookRow,
} from "../CraftingHooks.js";

const { ApplicationV2, HandlebarsApplicationMixin } = (foundry as any).applications.api;
const Base: any = HandlebarsApplicationMixin(ApplicationV2);
const i18n = (key: string, data?: object) => game["i18n"].format(`beaversCrafting.craftingHooks.${key}`, data);

/** settings menu "Crafting hooks": the rows, their hook and whether they are active */
export class CraftingHooksConfig extends Base {
  static DEFAULT_OPTIONS = {
    id: "beavers-crafting-hooks",
    classes: ["beavers-crafting", "beavers-crafting-hooks"],
    window: { title: "beaversCrafting.craftingHooks.title", icon: "fas fa-link", resizable: true },
    position: { width: 520, height: "auto" },
    actions: {
      add: CraftingHooksConfig.add,
      edit: CraftingHooksConfig.edit,
      toggle: CraftingHooksConfig.toggle,
      remove: CraftingHooksConfig.remove,
    },
  };

  static PARTS = { list: { template: "modules/beavers-crafting/templates/crafting-hooks.hbs" } };

  async _prepareContext() {
    return { rows: getHookRows().map((row) => ({ ...row, builtin: isBuiltin(row.name), builtinTooltip: builtinTooltip(row.name) })) };
  }

  static add(this: CraftingHooksConfig) {
    new CraftingHookEdit({ list: this }).render(true);
  }

  static edit(this: CraftingHooksConfig, _event: Event, target: HTMLElement) {
    new CraftingHookEdit({ list: this, row: rowOf(target) }).render(true);
  }

  static async toggle(this: CraftingHooksConfig, _event: Event, target: HTMLElement) {
    const row = rowOf(target);
    if (!row) return;
    await saveHookRow({ ...row, active: !row.active });
    this.render();
  }

  /** only rows of your own: rows shipped with the module can be switched off or reset */
  static async remove(this: CraftingHooksConfig, _event: Event, target: HTMLElement) {
    const row = rowOf(target);
    if (!row || isBuiltin(row.name)) return;
    const confirmed = await (foundry as any).applications.api.DialogV2.confirm({
      window: { title: i18n("delete") },
      content: `<p>${i18n("deleteConfirm", { name: (foundry.utils as any).escapeHTML(row.name) })}</p>`,
      rejectClose: false,
    });
    if (!confirmed) return;
    await deleteHookRow(row.name);
    this.render();
  }
}

function rowOf(target: HTMLElement): CraftingHookRow | undefined {
  const name = target.closest<HTMLElement>("[data-name]")?.dataset.name;
  return getHookRows().find((row) => row.name === name);
}

/** add or edit a row: name (its id), hook, active, description and macro */
class CraftingHookEdit extends Base {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["beavers-crafting", "beavers-crafting-hook-edit"],
    window: { icon: "fas fa-link", resizable: true },
    position: { width: 640, height: "auto" },
    form: { handler: CraftingHookEdit.submit, closeOnSubmit: true },
    actions: { reset: CraftingHookEdit.reset },
  };

  static PARTS = { form: { template: "modules/beavers-crafting/templates/crafting-hook-edit.hbs" } };

  /** list: rendered again after saving; row: the row to edit, none to add one */
  constructor(options: { list?: CraftingHooksConfig, row?: CraftingHookRow } = {}) {
    super(options);
  }

  get title() {
    return this.options.row ? i18n("editTitle", { name: this.options.row.name }) : i18n("add");
  }

  async _prepareContext() {
    const row: CraftingHookRow = this.options.row ?? { name: "", hook: "checkResult", active: true, code: "", description: "" };
    const hooks = Object.fromEntries(Object.keys(CRAFTING_HOOKS).map((key) => [key, `${key} – ${i18n(`hooks.${key}`)}`]));
    return { row, hooks, builtin: isBuiltin(row.name), changed: isChanged(row), help: i18n(`help.${row.hook}`) };
  }

  /** the help below the macro follows the chosen hook */
  _onRender(context, options) {
    super._onRender(context, options);
    const select = this.element.querySelector("select[name=hook]");
    select?.addEventListener("change", () => {
      this.element.querySelector(".hook-help").innerHTML = i18n(`help.${select.value}`);
    });
  }

  static async reset(this: CraftingHookEdit) {
    await deleteHookRow(this.options.row.name);
    this.options.list?.render();
    await this.close();
  }

  static async submit(this: CraftingHookEdit, _event: Event, _form: HTMLFormElement, formData: any) {
    const data = formData.object;
    const name = String(data.name ?? "").trim();
    const oldName = this.options.row?.name;
    if (!name) {
      ui.notifications?.warn(i18n("nameRequired"));
      throw new Error(i18n("nameRequired"));
    }
    if (name !== oldName && getHookRows().some((row) => row.name === name)) {
      ui.notifications?.warn(i18n("nameTaken", { name }));
      throw new Error(i18n("nameTaken", { name }));
    }
    await saveHookRow({
      name,
      hook: data.hook,
      active: !!data.active,
      code: data.code ?? "",
      description: data.description ?? "",
    }, oldName);
    this.options.list?.render();
  }
}
