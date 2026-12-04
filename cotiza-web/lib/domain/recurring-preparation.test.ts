import {expect,it} from 'vitest';
import {preparationActionSchema,preparationSubtotal} from './recurring-preparation';
const line={lineId:'line',sku:'NP 01',description:'Licencia',quantity:'3',unitPrice:'0.015',claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio',objetoImp:'02' as const};
it('uses decimal rounding for edited quantities and rejects unsupported precision or zero quantities',()=>{
 expect(preparationSubtotal([line])).toBe('0.05');
 const action={action:'save',start:'2030-01-01',expectedRevision:2,vatRate:'0.16',lines:[line],notes:'Enero'};
 expect(preparationActionSchema.parse(action)).toMatchObject({lines:[{sku:'NP 01'}]});
 for(const quantity of ['0','-1','2.00001','NaN'])expect(preparationActionSchema.safeParse({...action,lines:[{...line,quantity}]}).success).toBe(false);
 expect(preparationActionSchema.safeParse({...action,automaticSend:true}).success).toBe(false);
});
it('requires explicit policy revisions and never accepts an automatic sending policy',()=>{
 const action={action:'policy',expectedAgreementRevision:2,expectedPolicyRevision:0,policy:{enabled:true,vatRate:'0.16'}};
 expect(preparationActionSchema.safeParse(action).success).toBe(true);
 expect(preparationActionSchema.safeParse({...action,policy:{...action.policy,automaticSend:true}}).success).toBe(false);
});
