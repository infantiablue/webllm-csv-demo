const Orders = (() => {
  const columns = Object.freeze(['order_id','date','amount','status']);
  const day = 86400000;
  const iso = t => new Date(t).toISOString().slice(0,10);
  const money = cents => (cents/100).toFixed(2);
  const fields = {
    build_chart: {metric:{type:'string',enum:['revenue','orders']},groupBy:{type:'string',enum:['week','day']},excludeRefunds:{type:'boolean'}},
    remove_refund_rows: {status:{type:'string',enum:['refunded']}}
  };
  const schema = properties => ({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
  const definitions = Object.entries(fields).map(([name, properties]) => ({type:'function',function:{name,parameters:schema(properties),description:name==='build_chart'
    ? 'Plot a chart. revenue sums amount; orders counts rows. Group by week or day. Set excludeRefunds to true only if the user wants to exclude refunded rows.'
    : 'Preview removal of refunded rows from the working copy. Only for an explicit request to remove or delete refund rows from the data, never for filtering a chart.'}}));
  const callSchema = {anyOf:definitions.map(({function:f})=>schema({name:{type:'string',enum:[f.name]},arguments:f.parameters}))};
  function records(source, delimiter=',') {
    const text=source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    const lines=[];
    let record=[], field='', state='start';
    function fieldEnd(){record.push(field.trim());field='';state='start';}
    function lineEnd(){fieldEnd();if(record.length>1||record[0]!=='')lines.push(record);record=[];}
    for(let i=0;i<text.length;i++) {
      const c=text[i];
      if(state==='quoted') {
        if(c==='"'&&text[i+1]==='"'){field+='"';i++;}
        else if(c==='"')state='closed';
        else field+=c;
      } else if(c===delimiter) fieldEnd();
      else if(c==='\n') lineEnd();
      else if(state==='closed') {if(c!==' '&&c!=='\t')throw Error('Unexpected text after a quoted field.');}
      else if(c==='"') {if(state!=='start')throw Error('Unexpected quote in a field.');state='quoted';}
      else {field+=c;state='unquoted';}
    }
    if(state==='quoted')throw Error('A quoted field is missing its closing quote.');
    lineEnd();
    return lines;
  }
  function table(source){
    const candidates=[];
    for(const delimiter of [',',';','\t']){
      try{
        const [headers,...rows]=records(source,delimiter);
        if(headers?.length&&headers.every(Boolean)&&new Set(headers).size===headers.length&&rows.every(r=>r.length===headers.length))candidates.push({headers,rows});
      }catch{ /* A quote may be valid only with the correct separator. */ }
    }
    const out=candidates.sort((a,b)=>b.headers.length-a.headers.length)[0];
    if(!out||(out.headers.length===1&&/[;,\t]/.test(out.headers[0])))throw Error('Expected distinct column headers and the same number of fields on each row.');
    if(out.rows.length>5000||out.headers.length>100)throw Error('Use up to 5,000 rows and 100 columns.');
    return out;
  }
  const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
  const numberPattern=/^[+-]?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/;
  function dateParts(value){
    const token=value.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$)/i);
    if(token)return {year:+token[1],m:+token[2],d:+token[3],iso:true};
    const slash=value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|[ T]\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$)/i);
    return slash?{year:+slash[3],m:+slash[1],d:+slash[2],iso:false}:null;
  }
  function profile(data){return data.headers.map((name,i)=>{
    const cells=data.rows.map(r=>r[i]).filter(Boolean);
    return {id:'c'+i,name,type:!cells.length?'empty':cells.every(v=>numberPattern.test(v))?'number':cells.every(v=>dateParts(v))?'date':'text'};
  });}
  function datesFor(data,i,style){
    const parts=data.rows.map(r=>r[i]?dateParts(r[i]):null), slash=parts.filter(p=>p&&!p.iso);
    if(style==='auto'&&slash.length){
      const mdy=slash.some(p=>p.d>12),dmy=slash.some(p=>p.m>12);
      if((mdy&&dmy)||(!mdy&&!dmy&&slash.some(p=>p.m!==p.d)))throw Error('Slash dates are ambiguous or mixed. Choose the CSV’s date format before charting.');
      style=dmy?'dmy':'mdy';
    }
    return parts.map((p,n)=>{
      if(!p){if(data.rows[n][i])throw Error('Invalid date in row '+(n+1)+'.');return null;}
      const swap=!p.iso&&style==='dmy', m=swap?p.d:p.m, d=swap?p.m:p.d;
      const iso=[String(p.year).padStart(4,'0'),String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
      const date=new Date(iso+'T00:00:00Z');
      if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==iso)throw Error('Invalid calendar date in row '+(n+1)+'. Check the date format.');
      return date;
    });
  }
  function plan(prompt, headers, types=[]){
    const words=prompt.trim().toLowerCase().replace(/[?.!]+$/,'').replace(/\brenveue\b/g,'revenue');
    const time=words.match(/^(?:plot|chart|show)(?: me)? (.+?) (daily|weekly|monthly)$/);
    if(time){
      const date=types.filter(c=>c.type==='date'), values=types.filter(c=>c.name.toLowerCase()===time[1]&&c.type==='number');
      if(date.length!==1||values.length!==1)throw Error('This offline shortcut needs one date column and the exact name of a numeric column. Enable live inference to choose from multiple date columns.');
      return {op:'sum',value:values[0].name,group:date[0].name,bucket:{daily:'day',weekly:'week',monthly:'month'}[time[2]]};
    }
    const product=/^(?:plot|chart|show)(?: me)? (?:product[ _-]*line revenue|revenue by product[ _-]*line)$/.test(words);
    const request=words.match(/^(?:(?:plot|chart|show)(?: me)? )?(sum|total|average|count)(?: of)?\s+(.*?)\s+by\s+(.+)$/);
    if(!product&&!request)throw Error('Try “plot product line revenue”, “sum SALES by PRODUCTLINE”, or “count rows by Category”.');
    const [,op,metric,group]=product?[null,'sum','revenue','product line']:request;
    const column=(s, aliases=[])=>{
      const literal=headers.filter(h=>h.toLowerCase()===s);
      if(literal.length===1)return literal[0];
      const exact=headers.filter(h=>normalize(h)===normalize(s));
      const matches=exact.length?exact:headers.filter(h=>aliases.includes(normalize(h)));
      if(matches.length!==1)throw Error(matches.length?'More than one column matches “'+s+'”. Use its exact header.':'No column matches “'+s+'” in this CSV.');
      return matches[0];
    };
    if(op==='count'&&normalize(metric)!=='rows')throw Error('Use “count rows by [column]”.');
    return {op:op==='total'?'sum':op,value:op==='count'?null:column(metric,metric==='revenue'?['sales']:[]),group:column(group)};
  }
  function summarize(data,query,style='auto'){
    const gi=data.headers.indexOf(query.group), vi=data.headers.indexOf(query.value), groups=new Map();
    if(gi<0||(query.op!=='count'&&vi<0))throw Error('A chart column does not exist.');
    const time=query.bucket&&query.bucket!=='category', dates=time?datesFor(data,gi,style):null;
    for(const [i,row] of data.rows.entries()){
      let label=row[gi];
      if(dates){
        const date=dates[i];if(!date)continue;
        if(query.bucket==='week')date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7));
        if(query.bucket==='month')date.setUTCDate(1);
        label=date.toISOString().slice(0,10);
      }
      const value=query.op==='count'?'1':row[vi];
      if(value==='')continue;
      if(!numberPattern.test(value))throw Error('“'+query.value+'” must contain plain numbers with up to two decimal places.');
      const n=Math.round(Number(value)*100);
      const entry=groups.get(label)??{sum:0,count:0};
      if(!Number.isSafeInteger(n)||!Number.isSafeInteger(entry.sum+n))throw Error('A numeric total is too large.');
      entry.sum+=n;entry.count++;
      groups.set(label,entry);
    }
    if(!groups.size)throw Error('No values to chart.');
    return [...groups].map(([label,{sum,count}])=>({label:label||'(blank)',value:query.op==='average'?sum/(100*count):sum/100})).sort(time?(a,b)=>a.label.localeCompare(b.label):(a,b)=>b.value-a.value||a.label.localeCompare(b.label));
  }
  function parse(source) {
    const lines=records(source);
    const header=lines.shift();
    if(header?.length!==columns.length||!columns.every(c=>header.includes(c)))throw Error('Use exactly these headers: '+columns.join(', ')+'.');
    if(lines.length>5000)throw Error('Use a CSV with at most 5,000 orders.');
    const index=columns.map(c=>header.indexOf(c)), ids=new Set();
    return lines.map((cells,i)=>{
      const [id,date,amount,status]=index.map(j=>cells[j]);
      const bad=m=>{throw Error('Data row '+(i+1)+': '+m);};
      if(cells.length!==4)bad('expected four columns.');
      if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(id)||ids.has(id))bad('order_id must be unique and use letters, digits, underscores or hyphens, starting with a letter or digit.');
      const t=Date.parse(date+'T00:00:00Z');
      if(!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(t)||iso(t)!==date)bad('use a real date in YYYY-MM-DD format (2000–2099).');
      if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(amount))bad('use a nonnegative amount with up to two decimals.');
      if(!['paid','refunded'].includes(status))bad('status must be paid or refunded.');
      ids.add(id);
      const [whole,fraction='']=amount.split('.');
      return Object.freeze({id,date,cents:Number(whole)*100+Number(fraction.padEnd(2,'0')),status});
    });
  }
  function csv(rows){return [columns.join(','),...rows.map(r=>[r.id,r.date,money(r.cents),r.status].join(','))].join('\r\n')+'\r\n';}
  function aggregate(rows,args){
    const buckets=new Map();
    for(const r of rows){
      let t=Date.parse(r.date+'T00:00:00Z');
      if(args.groupBy==='week')t-=((new Date(t).getUTCDay()+6)%7)*day;
      if(!buckets.has(t))buckets.set(t,0);
      if(!args.excludeRefunds||r.status!=='refunded')buckets.set(t,buckets.get(t)+(args.metric==='revenue'?r.cents:1));
    }
    if(!buckets.size)return [];
    const dates=[...buckets.keys()], out=[];
    for(let t=Math.min(...dates),end=Math.max(...dates);t<=end;t+=(args.groupBy==='week'?7:1)*day)out.push({date:iso(t),value:buckets.get(t)??0});
    return out;
  }
  function exact(value,keys){return value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));}
  function decode(mode,raw){
    let name,args;
    if(mode==='native'){
      if(!Array.isArray(raw)||raw.length!==1||raw[0]?.type!=='function'||typeof raw[0].function?.arguments!=='string')throw Error('Expected one function call with JSON arguments.');
      name=raw[0].function.name;
      args=JSON.parse(raw[0].function.arguments);
    } else if(mode==='tag'||mode==='manual'){
      const text=typeof raw==='string'?raw.trim():'';
      if(mode==='tag'&&(!text.startsWith('<tool_call>')||!text.endsWith('</tool_call>')))throw Error('Expected one complete tool-call tag.');
      const body=JSON.parse(mode==='tag'?text.slice('<tool_call>'.length,-'</tool_call>'.length):text);
      if(!exact(body,['name','arguments']))throw Error('Expected one call with a name and arguments.');
      ({name,arguments:args}=body);
    } else throw Error('Unknown tool-call format.');
    if(typeof name!=='string'||!Object.hasOwn(fields,name))throw Error('Unknown tool.');
    const spec=fields[name];
    if(!exact(args,Object.keys(spec)))throw Error('The call has missing or extra arguments.');
    for(const [key,rule] of Object.entries(spec)){if(typeof args[key]!==rule.type||(rule.enum&&!rule.enum.includes(args[key])))throw Error('Unsupported value for '+key+'.');}
    return {name,args};
  }
  function decide(call,scope){
    if(scope==='chart'&&call.name==='build_chart')return 'chart';
    if(scope==='edit'&&call.name==='remove_refund_rows')return 'preview';
    return 'blocked';
  }
  function csvHints(prompt, columns){
    if(/\b(?:where|excluding|exclude|filter(?:ed)?|only|between|top\s+\d+|delete|remove|edit|export|download|overwrite|median|distinct)\b/i.test(prompt))throw Error('Uploaded CSVs support charting only: sum, average or row count, without filters or edits.');
    const grain=prompt.match(/\b(daily|weekly|monthly|(?:per|by|each) (?:day|week|month))\b/i)?.[0].toLowerCase();
    const bucket=grain?({daily:'day',weekly:'week',monthly:'month'}[grain]??grain.split(' ').at(-1)):/\b(?:over time|trend)\b/i.test(prompt)?null:'category';
    const op=/\b(?:count|how many|number of)\b/i.test(prompt)?'count':/\b(?:average|mean)\b/i.test(prompt)?'average':'sum';
    const tokens=prompt.toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
    const snippets=new Set(tokens.flatMap((_,i)=>tokens.slice(i,i+6).map((__,j)=>tokens.slice(i,i+j+1).join(''))));
    const mentions=c=>snippets.has(c.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu,''));
    const narrow=choices=>{const named=choices.filter(mentions);return named.length===1?named:choices;};
    const values=narrow(columns.filter(c=>c.type==='number'));
    const groups=narrow(columns.filter(c=>bucket==='category'?c.type!=='empty'&&(op==='count'||values.length!==1||c!==values[0]):c.type==='date'));
    if(!groups.length)throw Error(bucket==='category'?'No populated column to group by.':'No date column detected for this time chart.');
    if(op!=='count'&&!values.length)throw Error('No numeric column detected. Try counting rows by a column instead.');
    return {op,bucket,groups,values};
  }
  function csvPlan(which,raw,columns,prompt){
    const text=raw?.trim()??'';
    if(which==='tag'&&(!text.startsWith('<tool_call>')||!text.endsWith('</tool_call>')))throw Error('Expected a complete chart tool call.');
    const call=JSON.parse(which==='tag'?text.slice(11,-12):text);
    if(exact(call,['name','arguments'])&&call.name==='no_chart'&&exact(call.arguments,[]))throw Error('The model could not map this request to a supported chart. Try naming the value and grouping columns.');
    if(!exact(call,['name','arguments'])||call.name!=='chart_csv'||!exact(call.arguments,['op','value','group','bucket']))throw Error('Unsupported chart tool call.');
    const {op,value,group,bucket}=call.arguments;
    const x=columns.find(c=>c.name===group),y=columns.find(c=>c.name===value);
    if(!['sum','average','count'].includes(op)||!['category','day','week','month'].includes(bucket)||!x||x.type==='empty'||(op==='count'?value!==null:y?.type!=='number'))throw Error('The model selected an unsupported calculation or column.');
    const hints=csvHints(prompt,columns);
    if(op!==hints.op||!hints.groups.includes(x)||(y&&!hints.values.includes(y))||(hints.bucket&&hints.bucket!==bucket)||(bucket!=='category'&&x.type!=='date'))throw Error('The model’s chart does not match the request. Try naming the value and grouping columns.');
    return {op,value:y?.name??null,group:x.name,bucket};
  }
  return Object.freeze({columns,definitions,callSchema,parse,table,profile,plan,csvHints,csvPlan,summarize,csv,aggregate,decode,decide});
})();
