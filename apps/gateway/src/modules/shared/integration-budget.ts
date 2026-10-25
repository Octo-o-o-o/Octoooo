import type { IntegrationBudget } from '@anyvia/contracts/integration';
/** The closed command schema validates shapes before this shared projection. */
export function integrationBudgetRequirements(payload:unknown):{maximumCost:bigint;hardCostCap:boolean}{
  let maximumCost=0n,hardCostCap=false;
  const visit=(value:unknown):void=>{
    if(!value||typeof value!=='object')return;
    if(Array.isArray(value)){for(const v of value)visit(v);return;}
    const record=value as Record<string,unknown>;
    if(typeof record.maxCostMicros==='string'&&typeof record.hardCostCap==='boolean'&&typeof record.maxIterations==='number'){
      const b=value as IntegrationBudget,cost=BigInt(b.maxCostMicros);if(cost>maximumCost)maximumCost=cost;hardCostCap ||= b.hardCostCap;
    }
    for(const v of Object.values(record))visit(v);
  };visit(payload);return{maximumCost,hardCostCap};
}
