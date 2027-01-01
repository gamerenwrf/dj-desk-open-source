import {Component,type ReactNode} from 'react'

type Props={children:ReactNode;label:string}
export class LoadBoundary extends Component<Props,{failed:boolean}>{
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){
    if(!this.state.failed)return this.props.children
    return <div className="alert section-load-error" role="alert">
      <span>{this.props.label} не загрузился. Проверь интернет и обнови страницу.</span>
      <button type="button" className="button" onClick={()=>location.reload()}>Обновить страницу</button>
    </div>
  }
}
