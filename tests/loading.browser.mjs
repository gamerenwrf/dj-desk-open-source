import {makeDesk} from './browser-harness.mjs';
import assert from 'node:assert/strict';
const h=await makeDesk();
try{
 const {page,context}=h;
 const chart='**/assets/es6-*.js';
 const workspace='**/assets/workspace-pages-*.js';
 await context.route(chart,r=>r.abort('failed'));
 await context.route(workspace,r=>r.abort('failed'));
 await page.goto(h.origin);await page.getByLabel('Пароль').fill(h.pass);await page.getByRole('button',{name:'Войти'}).click();
 await page.getByRole('heading',{name:'Обзор',exact:true}).waitFor();
 await page.getByRole('alert').getByText(/График не загрузился/).waitFor();
 await page.getByRole('heading',{name:'Ближайшие выступления',exact:true}).waitFor();
 await page.evaluate(()=>location.hash='setlists');
 await page.getByRole('alert').getByText(/Раздел не загрузился/).waitFor();
 await page.getByRole('navigation',{name:'Мобильное меню'}).getByRole('link',{name:'Мероприятия',exact:true}).click();
 await page.getByRole('heading',{name:'Мероприятия',exact:true}).waitFor();
 await context.unroute(chart);await context.unroute(workspace);
 await page.evaluate(()=>location.hash='setlists');
 await page.getByRole('button',{name:'Обновить страницу',exact:true}).click();
 await page.getByRole('heading',{name:'Музыкальные сеты',exact:true}).waitFor();
 assert.equal(await page.getByRole('alert').count(),0);
 console.log('PASS failed chart/workspace chunk does not blank app; reload recovers');
}finally{await h.browser.close()}
