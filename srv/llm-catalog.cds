using {ZINSPECTION_APP_SRV as ext} from './external/ZINSPECTION_APP_SRV';


service LLM2Service {


    type LLMResponse {
        type    : String;
        message : String;
        data    : LargeString;
    }


    action generateQuery(question: String) returns LLMResponse;
}
