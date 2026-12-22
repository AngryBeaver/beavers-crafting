type ComponentType = "consumed" | "required" | "produced";
type DataType = "required" | "input" | "output";

type ComponentStatus = "success"|"error"|"locked"|"undefined"|"unknown";


interface ComponentChatData {
    component: ComponentData,
    type: ComponentType,
    status: ComponentStatus,
    isProcessed: boolean,
}

interface ChatData {
    name: string;
    img: string;
    components:{
        required:ComponentChatData[],
        consumed:ComponentChatData[],
        produced:ComponentChatData[]
    }
    status: string;
    beaversTests:{
        maxHits:number,
        maxFails:number,
        hits:number,
        fails:number,
        hitPer:number,
        failPer:number
    }
}
interface PreCastData {
    input: {
        [key: string]: {
            [key: string]: ComponentStatus
        }
    }
    required: {
        [key: string]: {
            [key: string]: ComponentStatus
        }
    }
    currencies?: { status: ComponentStatus }
}

interface Currency {
    name: string;
    value: number;
}

interface MacroResult<t> {
    value: t,
    error?: Error
}

interface AnyOfStoreData {
    macro: string
    /** "items" (default) or "actors": actors whose tokens are next to the crafter */
    target?: string
}

interface BeaversCraftingTests extends BeaversTests{
    consume: boolean,
    /** a success resets the failed checks: the crafting fails only after this many fails in a row */
    failsInARow?: boolean,
}

interface RecipeData {
    input: {
        [key: string]: {
            [key: string]: ComponentData
        }
    }
    output: {
        [key: string]: {
            [key: string]: ComponentData
        }
    }
    required: {
        [key: string]: {
            [key: string]: ComponentData
        }
    }
    ingredients?: {
        [key: string]: ComponentData
    }
    results?: {
        [key: string]: ComponentData
    }
    attendants?: {
        [key: string]: ComponentData
    },
    beaversTests?: BeaversCraftingTests
    tests?: Tests;
    currency?: Currency;
    tool?: string;
    macro?: string
    folder?: string
    instruction?: string
    /** "recipe" (default): who sees it can craft it; "blueprint": must be learned first */
    kind?: RecipeKind
    /** where it can be started; none: the crafting window */
    activation?: ActivationType[]
    /** per activation, how it starts; tokenContext.atOnce: without the crafting window */
    activationOptions?: { [type in ActivationType]?: { atOnce?: boolean } }
    /** instantly or by interaction; none: the world setting "Time to craft" */
    timeToCraft?: TimeToCraft
    /** ids of modules that must be active; none: always */
    modules?: string[]
}

type RecipeKind = "recipe" | "blueprint";
/** instantly: everything at once; interaction: the crafting waits in the crafting tab for the player's clicks */
type TimeToCraft = "instantly" | "interaction";
/** craftingWindow: listed in the crafting window; tokenContext: right-click a token that fits an actor in Required */
type ActivationType = "craftingWindow" | "tokenContext";


//legacy Test can be removed
type TestType = "skill" | "tool" | "ability" | "hit";

interface Tests {
    fails: number,
    consume: boolean,
    ands: {
        [key: number]: TestAnd,
    }
}

interface TestAnd {
    hits: number,
    ors: {
        [key: number]: TestOr,
    }
}

interface TestOr {
    check: number,
    type: TestType,
    uuid: string
}