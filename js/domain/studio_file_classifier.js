import { FormatRegistry } from './formats/format_registry.js';
import { classifyFolder } from '../services/vfs_manager.js';
const route=(value,label)=>({value,label});
export function classifyStudioFile(name,report=null){
    const ext=String(name).split('.').pop().toLowerCase();
    if(['mdb','accdb'].includes(ext))return {route:'access',routes:[route('access','Проводник Access'),route('archive','Только сохранить')],folder:'databases',reason:'База Microsoft Access · выбор таблицы в проводнике',count:null};
    if(['sqlite','sqlite3','db'].includes(ext))return {route:'sqlite',routes:[route('sqlite','Базы и Формы · копия SQLite'),route('archive','Только сохранить')],folder:'databases',reason:'Файл SQLite · рабочая копия таблиц в Базах и Формах',count:null};
    if(['pdf','html','htm','png','jpg','jpeg','webp'].includes(ext))return {route:'archive',routes:[route('archive','Только сохранить')],folder:classifyFolder(name),reason:'Готовый документ / изображение. Сохраняется оригинал.',count:null};
    const rows=report?.rawRecords||report?.mappedRecords||report?.records||[],headers=report?.rawHeaders||report?.canonicalHeaders||[];
    const analysis=report?FormatRegistry.scoreFormat(headers,name,rows):null;
    let driver=report?.driverId==='otkaz'||report?.driverId==='price'?report.driverId:report?.suggestedDriverId||analysis?.driverId;
    const order=/заказ|order/i.test(name)&&driver!=='otkaz';
    const registry=/грлс|есклп|mdlpgtins|гтин.*лекар/i.test(name)||headers.some(h=>/международное непатентованное|регистрационное удостоверение/i.test(h));
    if(!driver)driver=classifyFolder(name)==='prices'?'price':classifyFolder(name)==='refusals'?'otkaz':'nakl';
    return {route:registry?'registry':order?'order':driver==='price'?'price':driver==='otkaz'?'otkaz':'edi',folder:classifyFolder(name,registry?'price':driver),reason:registry?'Похоже на реестр лекарств':order?'Похоже на заказ поставщику':(report?'Похоже: ':'По имени файла (содержимое не подтверждено): ')+({price:'прайс-лист',otkaz:'дефектура / отказ',nakl:'приходная накладная'}[driver])+(report&&analysis?.reason?' · '+analysis.reason:''),count:report?rows.length:null,sample:rows.slice(0,12),routes:[route('edi','Редактор накладной (NAKL)'),route('price','Редактор прайса (PRICE)'),route('otkaz','Редактор отказов (OTKAZ)'),route('scanner','Каталог Сканкода'),route('registry','Импорт ГРЛС / ЕСКЛП'),route('order','Заказ для сверки'),...(['dbf','xlsx'].includes(ext)?[route('access-lite','Базы и Формы · локальная копия')]:[]),route('erp','Mini-ERP · импорт таблицы без изменения остатков'),route('archive','Только сохранить')]};
}
