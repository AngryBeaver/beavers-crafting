import {Result} from "./Result.js";
import type {Crafting} from "./Crafting.js";
import {callCheckResultHook} from "./CheckResultHook.js";


export class TestHandler{
    beaversTests:BeaversCraftingTests
    result:Result;
    initiatorData:InitiatorData;

    constructor(beaversTests:BeaversCraftingTests,result:Result,actor:Actor){
        this.beaversTests = beaversTests;
        this.result = result;
        this.initiatorData={
            userId: game["user"].id,
            actorId: actor.id || "",
            sceneId: canvas?.scene?.id||"",
        }
        TestHandler.initialize(result,beaversTests);
    }

    static getMaxHits(beaversTests:BeaversCraftingTests):number{
        let max = 0;
        Object.values(beaversTests.ands).forEach((and)=>{
            max += and.hits;
        });
        return max;
    }

    static initialize(result:Result,beaversTests:BeaversCraftingTests){
        result._initTests(TestHandler.getMaxHits(beaversTests),beaversTests.fails);
    }

    getCurrentTestAnd():BeaversTestAnd{
        return this._currentTestAnd().and;
    }

    /** the step the next check is for, and how many successes it still needs */
    private _currentTestAnd(): { and: BeaversTestAnd, missingHits: number } {
        let iterate = 0;
        for(const and of Object.values(this.beaversTests.ands)){
            iterate += and.hits;
            if(this.result._tests.hits<iterate){
                return {and, missingHits: iterate - this.result._tests.hits};
            }
        }
        throw Error("no Additional Tests found");
    }
    nextTest():string{
        try {
            const currentTest = this.getCurrentTestAnd();
            if(Object.keys(currentTest.ors).length == 1){
                const serializedTest = Object.values(currentTest.ors)[0];
                return this.getTest(serializedTest).render();
            }
            return "process";
        }catch(e){
            return "process"
        }
    }

    hasAdditionalTests():boolean{
        if(this.result.hasError()){
            return false
        }
        if(TestHandler.getMaxHits(this.beaversTests)<=this.result._tests.hits){
            return false
        }
        try{
            this.getCurrentTestAnd();
        }catch(e){
            console.warn(e.message);
            return false;
        }
        return true;
    }


    /**
     * rolls the current check; listeners of the hook "beavers-crafting.checkResult" may change it before it counts.
     * @returns false when the choice of the check was closed: "not now", nothing is rolled or counted
     */
    async test(crafting: Crafting): Promise<boolean>{
        const check = await this.selectTestChoice();
        if (check === undefined) {
            return false;
        }
        const test = this.getTest(check);
        const progress = {...this.result._tests};
        const result = await callCheckResultHook(
            {actor: crafting.actor, crafting, check, progress},
            () => test.action(this.initiatorData));
        // more successes than the step still needs do not count for the next step
        const hits = Math.min(result.success, this._currentTestAnd().missingHits);
        this.result.updateTests(hits,result.fail,!!this.beaversTests.failsInARow);
        return true;
    }

    /** the check to roll; undefined when the dialog was closed without a choice */
    async selectTestChoice():Promise<SerializedTest<any> | undefined>{
        const choices = {};
        const testAnd = this.getCurrentTestAnd();
        //fix name for tool uuid !
        for(const [id,or] of  Object.entries(testAnd.ors)){
            choices[id] = {text:this.getTest(or).render()}
        }
        const choice = await beaversSystemInterface.uiDialogSelect({choices:choices});
        return choice ? testAnd.ors[choice] : undefined;
    }

    getTest(serializedTest: SerializedTest<any>):Test<any>{
        return beaversSystemInterface.testClasses[serializedTest.type].create(serializedTest.data)
    }

}