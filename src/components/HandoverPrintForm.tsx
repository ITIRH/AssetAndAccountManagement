'use client';

import React from 'react';
import { EmployeeCombinedData } from '@/lib/types';
import { formatPersonName } from '@/lib/format';

interface HandoverPrintFormProps {
  employees: EmployeeCombinedData[];
}

const AGREEMENT_TERMS = [
  'I understand the equipment is property of UNDP and is provided to me temporarily into the custody.',
  'Use of equipment by other family members is not allowed.',
  'I will use the equipment appropriately for business purposes in line with UNDP rules.',
  'I will care for the equipment assigned to me and not leave it unsupervised in unsecured locations.',
  'I will not loan the equipment to another individual(s)/organizations.',
  'I will report the loss, theft, or the need for repairs.',
  'I will not disassemble any part of the equipment or attempt any repairs.',
  'I will not deface or alter the serial number sticker on the equipment.',
  'I understand that the equipment and its contents may be inspected at any time.',
  'I agree to return the equipment, carrying case, power cord, and any other accessories assigned to me in working condition before my last working day with UNDP or upon request.',
  'I will reimburse UNDP for any fines caused by damage, misuse, neglect, or loss, including theft'
];

export default function HandoverPrintForm({ employees }: HandoverPrintFormProps) {
  if (!employees || employees.length === 0) return null;

  const formattedDate = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  return (
    <div className="hidden print:block bg-white text-black">
      {employees.map((emp) => {
        const displayName = formatPersonName(emp.employee_name) || `Employee #${emp.employee_id}`;
        const possessions = emp.possession || [];

        return (
          <section key={emp.employee_id} className="handover-page">
            {/* Top Header */}
            <div style={{ position: 'relative', minHeight: '42mm' }}>
              <div
                style={{
                  fontSize: '10.5pt',
                  lineHeight: 1.28,
                  color: '#000000',
                  paddingRight: '26mm'
                }}
              >
                <div>United Nations Development Programme</div>
                <div>Regional bureau for Europe and the CIS</div>
                <div>Istanbul Regional Hub</div>
              </div>

              <img
                src="/UNDP_emblem.png"
                alt="UNDP Logo"
                style={{
                  position: 'absolute',
                  top: 0,
                  right: '4mm',
                  width: '18.5mm',
                  height: 'auto',
                  display: 'block'
                }}
              />

              {/* Centered Form Title & Dynamic Employee Name */}
              <div
                style={{
                  textAlign: 'center',
                  marginTop: '7mm',
                  paddingRight: '10mm'
                }}
              >
                <h1
                  style={{
                    fontSize: '19pt',
                    fontWeight: 700,
                    color: '#000000',
                    margin: 0,
                    lineHeight: 1.2
                  }}
                >
                  Equipment Loan Agreement Form
                </h1>
                <div
                  style={{
                    fontSize: '15.5pt',
                    fontWeight: 700,
                    color: '#000000',
                    marginTop: '4.5mm',
                    lineHeight: 1.2
                  }}
                >
                  {displayName}
                </div>
              </div>
            </div>

            {/* Dynamic Assets Table */}
            <div style={{ marginTop: '7mm' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontFamily: 'Arial, Helvetica, sans-serif'
                }}
              >
                <thead>
                  <tr style={{ backgroundColor: '#d2dfea' }}>
                    <th
                      style={{
                        width: '16%',
                        textAlign: 'left',
                        padding: '5px 8px',
                        fontSize: '9.5pt',
                        fontWeight: 700,
                        color: '#000000',
                        letterSpacing: '0.01em'
                      }}
                    >
                      ASSET TAG
                    </th>
                    <th
                      style={{
                        width: '36%',
                        textAlign: 'left',
                        padding: '5px 8px',
                        fontSize: '9.5pt',
                        fontWeight: 700,
                        color: '#000000',
                        letterSpacing: '0.01em'
                      }}
                    >
                      ITEM NAME
                    </th>
                    <th
                      style={{
                        width: '20%',
                        textAlign: 'left',
                        padding: '5px 8px',
                        fontSize: '9.5pt',
                        fontWeight: 700,
                        color: '#000000',
                        letterSpacing: '0.01em'
                      }}
                    >
                      TYPE
                    </th>
                    <th
                      style={{
                        width: '28%',
                        textAlign: 'left',
                        padding: '5px 8px',
                        fontSize: '9.5pt',
                        fontWeight: 700,
                        color: '#000000',
                        letterSpacing: '0.01em'
                      }}
                    >
                      SERIAL NUMBER
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {possessions.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        style={{
                          padding: '10px 8px',
                          fontSize: '9.5pt',
                          color: '#555555',
                          fontStyle: 'italic'
                        }}
                      >
                        No active equipment currently assigned.
                      </td>
                    </tr>
                  ) : (
                    possessions.map((item, idx) => (
                      <tr key={`${item.asset_tag}-${idx}`}>
                        <td
                          style={{
                            padding: '5px 8px',
                            fontSize: '9.5pt',
                            color: '#1a1a1a',
                            verticalAlign: 'top'
                          }}
                        >
                          {item.asset_tag || '—'}
                        </td>
                        <td
                          style={{
                            padding: '5px 8px',
                            fontSize: '9.5pt',
                            color: '#1a1a1a',
                            verticalAlign: 'top'
                          }}
                        >
                          {item.item_number || '—'}
                        </td>
                        <td
                          style={{
                            padding: '5px 8px',
                            fontSize: '9.5pt',
                            color: '#1a1a1a',
                            verticalAlign: 'top'
                          }}
                        >
                          {item.cadescription || 'IT - Laptops'}
                        </td>
                        <td
                          style={{
                            padding: '5px 8px',
                            fontSize: '9.5pt',
                            color: '#1a1a1a',
                            verticalAlign: 'top'
                          }}
                        >
                          {item.serial_number || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Bottom Section: Agreement Terms, Signature, Date & Footer */}
            <div style={{ marginTop: 'auto', paddingTop: '12mm' }}>
              {/* 11 Agreement Terms */}
              <div
                style={{
                  paddingLeft: '14mm',
                  paddingRight: '10mm',
                  fontSize: '8.4pt',
                  lineHeight: 1.34,
                  color: '#000000'
                }}
              >
                {AGREEMENT_TERMS.map((term, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      marginBottom: '1px'
                    }}
                  >
                    <span style={{ width: '6.5mm', flexShrink: 0 }}>{idx + 1}.</span>
                    <span>{term}</span>
                  </div>
                ))}
              </div>

              {/* Borrower Signature & Date */}
              <div
                style={{
                  paddingLeft: '14mm',
                  marginTop: '14mm',
                  fontSize: '8.8pt',
                  color: '#000000'
                }}
              >
                <div>Borrower Signature: ___________________________</div>
                <div style={{ marginTop: '12mm' }}>{formattedDate}</div>
              </div>

              {/* Istanbul Regional Hub Footer */}
              <div
                style={{
                  marginTop: '13mm',
                  textAlign: 'center',
                  fontSize: '8pt',
                  lineHeight: 1.38,
                  color: '#000000'
                }}
              >
                <div>Istanbul Regional Hub</div>
                <div>Key Plaza, Abide-I Hurriyet Cad. Istiklal Sok. No:11, Sisli, Istanbul, 34381 TURKEY</div>
                <div>
                  E-mail: registry.irh@undp.org; web: http://europeandcis.undp.org • Facebook:
                  https://www.facebook.com/UNDPinEuropeandCIS
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
