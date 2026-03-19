using {ZINSPECTION_APP_SRV as ext} from './external/ZINSPECTION_APP_SRV';


service LLMService {

  entity DefectCode        as
    projection on ext.DefectCodeSet {
      key Document,
      key Sequencenumber,
      key CarrierNumber,
      key InspectionDate,
      key CodeSeq,
          CodeText
    };

  entity InspectionSummary as projection on ext.InspectionSummarySet;

  // action generateQuery(question: String)     returns many InspectionSummary;
  action generateQuery(question: String)     returns {
    type    : String;
    message : String;
    data    : LargeString;
  };

  action generateQuerydemo(question: String) returns String;     
  action testGroq(question: String) returns String;       
}
  