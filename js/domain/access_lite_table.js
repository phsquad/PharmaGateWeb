import { decimal, expiryDate } from '../engine/edge_case_guard.js';
import { accessText } from '../services/access_transfer.js';

export const LITE_TYPES = Object.freeze({
    text:'Текст', number:'Число / деньги', date:'Дата', choice:'Выпадающий список', barcode:'Штрихкод'
});
const MAX_ROWS = 100000;
const MAX_CELLS = 2000000;
const normalized = value => String(value??'').trim();
const uniqueKey = value => normalized(value).toLocaleLowerCase('ru');
const sameColumn = (columns,index) => Number.isInteger(index)&&index>=0&&index<columns.length;

export function assertLiteSize(rows, columns) {
    if(rows>MAX_ROWS||rows*columns>MAX_CELLS)
        throw Error('Таблица слишком велика для Баз и Форм. Разделите её на меньшие таблицы.');
}

function scalar(value) {
    if(value==null)return null;
    if(value instanceof Date)return expiryDate(value);
    if(typeof value==='number')return Number.isFinite(value)?value:null;
    return accessText(value);
}

function columnType(name,sourceType,values) {
    const field=uniqueKey(name);
    if(/ean|gtin|barcode|штрих.?код/.test(field))return 'barcode';
    if((sourceType==='D'||/date|time/i.test(sourceType))&&values.every(v=>v===null||expiryDate(v)))return 'date';
    const populated=values.filter(v=>v!==null&&v!=='');
    if(populated.length&&populated.every(v=>typeof v==='number'))return 'number';
    return 'text';
}

function uniqueName(name,used) {
    const base=normalized(name).slice(0,120)||'Поле';
    let result=base;
    for(let n=2;used.has(uniqueKey(result));n++)result=base.slice(0,110)+' ('+n+')';
    used.add(uniqueKey(result));
    return result;
}

export function makeLiteTable({name, source, columns, rows, id=crypto.randomUUID()}) {
    if(!columns.length)throw Error('В таблице нет полей.');
    assertLiteSize(rows.length,columns.length);
    const used=new Set();
    const values=rows.map(row=>columns.map((column,i)=>scalar(Array.isArray(row)?row[i]
        : Object.hasOwn(row,column.name)?row[column.name]:null)));
    const fields=columns.map(({name,type=''},i)=>{
        const kind=columnType(name,type,values.map(row=>row[i]));
        if(kind==='barcode')for(const row of values)if(row[i]!==null)row[i]=String(row[i]);
        if(kind==='date')for(const row of values)row[i]=expiryDate(row[i]);
        return {name:uniqueName(name||'Поле '+(i+1),used),kind,options:[]};
    });
    return {id,name:normalized(name).slice(0,200)||'Таблица',source,columns:fields,rows:values,revision:0};
}

export function liteCell(value,column) {
    const raw=normalized(value);
    if(!raw)return null;
    switch(column.kind){
    case 'number': {
        const number=decimal(value);
        if(Number.isFinite(number))return number;
        break;
    }
    case 'date': {
        const date=expiryDate(value);
        if(date)return date;
        break;
    }
    case 'choice': if(column.options.includes(raw))return raw;break;
    case 'barcode': if(/^[0-9]{1,64}$/.test(raw))return raw;break;
    default: return String(value);
    }
    throw Error(`Поле «${column.name}»: введите значение типа «${LITE_TYPES[column.kind]}».`);
}

export function liteColumn(table,index,{name,kind,options=[]}) {
    const title=normalized(name);
    if(!title||title.length>120||!Object.hasOwn(LITE_TYPES,kind))
        throw Error('Укажите название поля и его тип.');
    if(index!==null&&!sameColumn(table.columns,index))throw Error('Поле не найдено.');
    if(table.columns.some((column,i)=>i!==index&&uniqueKey(column.name)===uniqueKey(title)))
        throw Error('Поле с таким названием уже существует.');
    const choices=[...new Set(options.map(normalized).filter(Boolean))];
    if(kind==='choice'&&!choices.length)throw Error('Перечислите варианты списка, каждый с новой строки.');
    const field={name:title,kind,options:kind==='choice'?choices:[]};
    const columns=table.columns.slice();
    if(index===null)columns.push(field);
    else columns[index]=field;
    assertLiteSize(table.rows.length,columns.length);
    const rows=index===null?table.rows.map(row=>[...row,null]):table.rows.map((row,rowIndex)=>{
        if(table.columns[index].kind===kind&&kind!=='choice')return row;
        try{
            const next=row.slice();
            next[index]=liteCell(row[index],field);
            return next;
        }catch(error){throw Error(`Запись ${rowIndex+1}. ${error.message}`);}
    });
    return {...table,columns,rows};
}

export function joinLiteTables(left,right,{leftKey,rightKey,mode='left',sumIndex=null}) {
    if(!sameColumn(left.columns,leftKey)||!sameColumn(right.columns,rightKey)||!['left','inner'].includes(mode))
        throw Error('Выберите таблицы, ключи и вид объединения.');
    const key=value=>normalized(value);
    const index=new Map();
    for(const row of right.rows){
        const id=key(row[rightKey]);
        if(!id)continue;
        if(!index.has(id))index.set(id,[]);
        index.get(id).push(row);
    }
    const used=new Set(left.columns.map(column=>uniqueKey(column.name)));
    const columns=[...left.columns,...right.columns.map(column=>({...column,
        name:uniqueName(right.name+' · '+column.name,used)}))];
    if(sumIndex!==null&&(!sameColumn(columns,sumIndex)||columns[sumIndex].kind!=='number'))
        throw Error('Для суммы выберите числовое поле.');
    const blank=right.columns.map(()=>null);
    const rows=[];
    let matched=0;
    let sum=0;
    for(const row of left.rows){
        const matches=index.get(key(row[leftKey]));
        if(matches)matched++;
        else if(mode==='inner')continue;
        for(const other of matches??[blank]){
            assertLiteSize(rows.length+1,columns.length);
            const joined=[...row,...other];
            if(sumIndex!==null)sum+=joined[sumIndex]??0;
            rows.push(joined);
        }
    }
    const table={id:crypto.randomUUID(),name:(left.name+' × '+right.name).slice(0,200),source:'Результат объединения',
        columns,rows,revision:0};
    return {table,matched,amount:sumIndex===null?null:sum};
}
