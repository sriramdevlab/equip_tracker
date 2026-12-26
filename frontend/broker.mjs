import {Aedes} from 'aedes'
import net from 'node:net'
import tls from 'node:tls'
import {readFileSync} from 'node:fs'
import {timingSafeEqual} from 'node:crypto'

const broker=await Aedes.createBroker()
const host=process.env.LAN_MQTT_IP
if(host){
  const secret=readFileSync('.lan/password')
  broker.authenticate=(client,user,password,done)=>{
    if(!client.conn.encrypted) return done(null,true)
    const valid=user==='simulator' && password?.length===secret.length &&
      timingSafeEqual(password,secret) && client.id==='linux-cnc' && !client.will
    done(null,Boolean(valid))
  }
  broker.authorizeSubscribe=(client,sub,done)=>done(null,client.conn.encrypted?null:sub)
  broker.authorizePublish=(client,packet,done)=>{
    const allowed=/^industrial\/v1\/demo\/plant-1\/cnc-00[1-6]\/telemetry$/.test(packet.topic)
    if(client?.conn.encrypted && (!allowed || packet.retain || packet.payload.length>16384))
      return done(new Error('Publish denied'))
    done(null)
  }
  const server=tls.createServer({
    key:readFileSync('.lan/server.key'),cert:readFileSync('.lan/server.crt'),minVersion:'TLSv1.2'
  },broker.handle)
  server.on('error',err=>console.error('LAN MQTT unavailable:',err.message))
  server.listen(8883,host,()=>console.log('MQTT TLS on '+host+':8883'))
}
net.createServer(broker.handle).listen(1883,'127.0.0.1',()=>console.log('Local MQTT on 127.0.0.1:1883'))
