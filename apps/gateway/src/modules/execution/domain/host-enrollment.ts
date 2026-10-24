/** Legacy host/1 credentials predate this optional enrollment metadata.
 * New bound enrollment/2 needs the exact enforced binding version; neither a
 * missing tag nor another major can be promoted during restore or downgrade. */
export function hostEnrollmentNeedsReauthorization(node:Record<string,unknown>):boolean{
  if(node.enrollment_format===undefined||node.enrollment_format==='anyvia.host.enrollment/1')return false;
  return node.enrollment_format!=='anyvia.host.enrollment/2'||node.enrollment_binding_version!==2;
}
